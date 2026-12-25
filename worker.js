// FIX RATIONALE: Added zero-cost 3-layer spam protection (honeypot, 3s time-trap, origin check, validation, and per-IP cooldown) to /api/audit before Phase 2 public distribution.
const ALLOWED_ORIGINS = [
  "https://ghlba.com",
  "https://www.ghlba.com",
  "https://ghlba.boush.workers.dev",
];

// Lightweight per-isolate IP cooldown map (60s window)
const ipCooldown = new Map();
const COOLDOWN_MS = 60_000;
const MIN_SUBMIT_MS = 3_000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/audit") {
      const origin = request.headers.get("Origin") || "";
      const allowedOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];

      const headers = {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": allowedOrigin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Accept",
      };

      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers });
      }

      if (request.method !== "POST") {
        return new Response(
          JSON.stringify({ ok: false, error: "Method not allowed" }),
          { status: 405, headers }
        );
      }

      // 1. Origin check (block direct cross-site POST spam)
      if (origin && !ALLOWED_ORIGINS.includes(origin)) {
        return new Response(
          JSON.stringify({ ok: false, error: "Forbidden origin" }),
          { status: 403, headers }
        );
      }

      // 2. Per-IP cooldown check
      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      const now = Date.now();
      const lastHit = ipCooldown.get(clientIp) || 0;
      if (now - lastHit < COOLDOWN_MS) {
        return new Response(
          JSON.stringify({ ok: false, error: "Please wait a minute before sending another request." }),
          { status: 429, headers }
        );
      }

      try {
        const formData = await request.formData();

        // 3. Honeypot check: silently succeed if bot filled hidden field
        const honeypot = (formData.get("website") || "").toString().trim();
        if (honeypot.length > 0) {
          return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
        }

        // 4. Time-trap check: silently succeed if submitted faster than 3 seconds
        const formTs = parseInt((formData.get("form_ts") || "0").toString(), 10);
        if (!formTs || now - formTs < MIN_SUBMIT_MS) {
          return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
        }

        const name = (formData.get("name") || "").toString().trim();
        const email = (formData.get("email") || "").toString().trim();
        const plan = (formData.get("plan") || "Not specified").toString().trim().slice(0, 60);
        const message = (formData.get("message") || "").toString().trim();

        // 5. Strict input validation & length caps
        const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
        if (!name || name.length > 100 || !emailOk || email.length > 150) {
          return new Response(
            JSON.stringify({ ok: false, error: "Please provide a valid name and email." }),
            { status: 400, headers }
          );
        }
        if (message.length < 10 || message.length > 2000) {
          return new Response(
            JSON.stringify({ ok: false, error: "Message must be between 10 and 2000 characters." }),
            { status: 400, headers }
          );
        }

        ipCooldown.set(clientIp, now);

        // Periodic cleanup to keep memory tidy
        if (ipCooldown.size > 500) {
          for (const [ip, ts] of ipCooldown.entries()) {
            if (now - ts > COOLDOWN_MS) ipCooldown.delete(ip);
          }
        }

        await env.EMAIL.send({
          to: "boushadel@gmail.com",
          from: "audit@ghlba.com",
          replyTo: email,
          subject: "New GHLBA Audit Request: " + name + " (" + plan + ")",
          text:
            "Name: " + name + "\n" +
            "Email: " + email + "\n" +
            "Plan: " + plan + "\n" +
            "IP: " + clientIp + "\n\n" +
            "Message:\n" + message,
        });

        return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
      } catch (err) {
        return new Response(
          JSON.stringify({ ok: false, error: "Send failed" }),
          { status: 500, headers }
        );
      }
    }

    // FIX RATIONALE: Added zero-cost server-side event tracking endpoint (/api/event) so Phase 2 distribution experiments (UTM source + CTA clicks) are measurable in Cloudflare Worker Logs without exposing a client-side debug drawer or adding third-party trackers.
    if (url.pathname === "/api/event" && request.method === "POST") {
      const origin = request.headers.get("Origin") || "";
      if (origin && !ALLOWED_ORIGINS.includes(origin)) {
        return new Response(null, { status: 403 });
      }
      try {
        const data = await request.json();
        console.log(
          JSON.stringify({
            type: "ghlba_event",
            event: String(data.event || "unknown").slice(0, 40),
            plan: String(data.plan || "").slice(0, 20),
            source: String(data.source || "direct").slice(0, 60),
            campaign: String(data.campaign || "").slice(0, 60),
            ref: String(data.ref || "").slice(0, 120),
            country: request.headers.get("CF-IPCountry") || "XX",
            ts: new Date().toISOString(),
          })
        );
      } catch (e) {
        console.warn("Invalid /api/event payload");
      }
      return new Response(null, { status: 204 });
    }

    return env.ASSETS.fetch(request);
  },
};
