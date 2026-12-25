export async function onRequestPost(context) {
  const { request, env } = context;

  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "https://ghlba.com",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
  };

  try {
    const formData = await request.formData();
    const name = (formData.get("name") || "No name").toString().trim();
    const email = (formData.get("email") || "No email").toString().trim();
    const plan = (formData.get("plan") || "Not specified").toString().trim();
    const message = (formData.get("message") || "").toString().trim();

    if (!env.EMAIL) {
      return new Response(
        JSON.stringify({ ok: false, error: "EMAIL binding is not configured in Cloudflare." }),
        { status: 500, headers }
      );
    }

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
      JSON.stringify({ ok: false, error: err && err.message ? err.message : "Send failed" }),
      { status: 500, headers }
    );
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "https://ghlba.com",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Accept",
    },
  });
}
