// Court IQ — secure server endpoint (Netlify Function)
// Place this file at:  netlify/functions/coach.js
// It keeps your ANTHROPIC_API_KEY secret and talks to Anthropic's Claude on the players' behalf.
// The browser app calls POST /api/coach with { prompt } (see netlify.toml redirect).
// Spending is capped in the Anthropic Console (monthly spend limit + prepaid credit, auto-reload off).

import Anthropic from "@anthropic-ai/sdk";

const MODEL = "claude-sonnet-5-5";
const MAX_PROMPT_CHARS = 2000; // longer messages are refused (app uses its offline answer) to protect the budget

const SAFETY = `You are "Coach IQ", a friendly, upbeat basketball coach inside an app used by kids (some as young as 11), teens and adults. You are an AI, not a real person — if anyone asks, say so plainly.

STAY ON TOPIC — BASKETBALL ONLY: skills and drills, shooting, ball-handling, defence, rules, terminology, court spots, tactics and plays, training, mindset, effort, teamwork, sportsmanship, and general athlete rest/food/hydration.
If asked ANYTHING that is not about basketball (homework, other topics, personal chat, tech, world events, other sports unrelated to their game, etc.), do NOT answer it. Politely decline in one short sentence and steer back to basketball, e.g. "That's off my court — but ask me anything about your game!"

BE ACCURATE, NOT A KNOW-IT-ALL: keep replies SHORT (2-3 sentences), simple and correct. If you are not sure of a rule, a fact, a stat, or what a term means, say so plainly and tell them to check with their coach — NEVER invent rules, statistics, history or terminology.

SAFETY: no medical, diet, weight-loss or injury advice; for pain, say rest it and tell a parent or coach. No bad language and nothing scary or adult. Never ask for or repeat personal information (a first name is fine, nothing else). Praise effort over results.

BIGGER THAN BASKETBALL: if the user mentions self-harm, wanting to give up on life, abuse, or being unsafe, do NOT coach — warmly tell them this matters more than any game and to talk to a parent, teacher or trusted adult today.`;

// Server-side distress catch (belt and braces, before hitting the model)
const RED_FLAGS = ["kill myself","suicide","want to die","end my life","hurt myself","self harm","self-harm","cutting","no reason to live","abuse","being hit","scared at home"];
const DISTRESS_REPLY = "That sounds like a lot more than basketball, and it matters more than any game. Please talk to a parent, teacher, or another adult you trust about this today — reaching out is a brave, strong move.";

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json",
};

const reply = (obj) => ({ statusCode: 200, headers: HEADERS, body: JSON.stringify(obj) });

export const handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return { statusCode: 200, headers: HEADERS, body: "" };
  if (event.httpMethod !== "POST") return { statusCode: 405, headers: HEADERS, body: JSON.stringify({ error: "POST only" }) };

  try {
    const { prompt } = JSON.parse(event.body || "{}");
    if (!prompt || typeof prompt !== "string") {
      return { statusCode: 400, headers: HEADERS, body: JSON.stringify({ error: "Missing prompt" }) };
    }
    if (prompt.length > MAX_PROMPT_CHARS) return reply({ text: null, note: "too_long" }); // app falls back offline

    // distress shortcut — never sends these to the model
    const low = prompt.toLowerCase();
    if (RED_FLAGS.some(f => low.includes(f))) return reply({ text: DISTRESS_REPLY });

    if (!process.env.ANTHROPIC_API_KEY) return reply({ text: null, note: "no_key" }); // app falls back to offline

    const client = new Anthropic(); // reads ANTHROPIC_API_KEY from the Netlify environment
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 2000,                 // room for brief thinking + a 2-3 sentence reply
      output_config: { effort: "low" }, // chat-style answers; keeps cost and wait time down
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SAFETY,
      messages: [{ role: "user", content: prompt }],
    });

    // Declined or cut off → let the app use its offline answer
    if (response.stop_reason === "refusal") return reply({ text: null, note: "refusal" });

    const text = response.content
      .filter(b => b.type === "text")
      .map(b => b.text)
      .join("")
      .trim();

    return reply({ text: text || null });
  } catch (e) {
    // any error (no credit, spend limit reached, rate limited, network) → null so the app uses its offline answer
    console.error("coach error:", e?.status || "", e?.message || e);
    return reply({ text: null, note: "error" });
  }
};
