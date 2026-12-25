// FIX RATIONALE: Removed client-clock time-trap (risked dropping real leads with skewed clocks) and replaced with Cloudflare Turnstile verification alongside honeypot, origin check, validation, and per-IP cooldown.
const ALLOWED_ORIGINS = [
  "https://ghlba.com",
  "https://www.ghlba.com",
  "https://ghlba.boush.workers.dev",
];

const ipCooldown = new Map();
const COOLDOWN_MS = 60_000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // 1. Audit Request Form API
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

      if (origin && !ALLOWED_ORIGINS.includes(origin)) {
        return new Response(
          JSON.stringify({ ok: false, error: "Forbidden origin" }),
          { status: 403, headers }
        );
      }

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

        // Honeypot: silently succeed if bot filled hidden field
        const honeypot = (formData.get("website") || "").toString().trim();
        if (honeypot.length > 0) {
          return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
        }

        // Cloudflare Turnstile verification (active once TURNSTILE_SECRET_KEY is configured in Worker Secrets)
        if (env.TURNSTILE_SECRET_KEY) {
          const token = (formData.get("cf-turnstile-response") || "").toString().trim();
          if (!token) {
            return new Response(
              JSON.stringify({ ok: false, error: "Please complete the human verification check." }),
              { status: 400, headers }
            );
          }

          const verifyBody = new FormData();
          verifyBody.append("secret", env.TURNSTILE_SECRET_KEY);
          verifyBody.append("response", token);
          verifyBody.append("remoteip", clientIp);

          const verifyRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
            method: "POST",
            body: verifyBody,
          });
          const verifyJson = await verifyRes.json();
          if (!verifyJson.success) {
            return new Response(
              JSON.stringify({ ok: false, error: "Verification failed. Please refresh and try again." }),
              { status: 403, headers }
            );
          }
        }

        const name = (formData.get("name") || "").toString().trim();
        const email = (formData.get("email") || "").toString().trim();
        const plan = (formData.get("plan") || "Not specified").toString().trim().slice(0, 60);
        const message = (formData.get("message") || "").toString().trim();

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

    // 2. Event Tracking API (/api/event)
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
      } catch (e) {}
      return new Response(null, { status: 204 });
    }

    return env.ASSETS.fetch(request);
  },
};
