export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Handle the Audit Form API
    if (url.pathname === "/api/audit") {
      const headers = {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "https://ghlba.com",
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

      try {
        const formData = await request.formData();
        const name = (formData.get("name") || "No name").toString().trim();
        const email = (formData.get("email") || "No email").toString().trim();
        const plan = (formData.get("plan") || "Not specified").toString().trim();
        const message = (formData.get("message") || "").toString().trim();

        await env.EMAIL.send({
          to: "boushadel@gmail.com",
          from: "audit@ghlba.com",
          replyTo: email,
          subject: `New GHLBA Audit Request: ${name} (${plan})`,
          text: `Name: ${name}\nEmail: ${email}\nPlan: ${plan}\n\nMessage:\n${message}`,
        });

        return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
      } catch (err) {
        return new Response(
          JSON.stringify({ ok: false, error: err?.message || "Send failed" }),
          { status: 500, headers }
        );
      }
    }

    // Serve index.html and static files for all other routes
    return env.ASSETS.fetch(request);
  },
};
