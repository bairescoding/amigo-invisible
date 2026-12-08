Deno.serve((request) => {
  if (request.method !== "GET") return new Response(null, {status: 405, headers: {Allow: "GET"}});
  return Response.json({probe: "amigo-ci-canary", revision: "native-ci-bot-37b052846b215ee015dd5efacdbe1200bfd2f6d5"}, {
    headers: {"Cache-Control": "no-store"}
  });
});
// Ensayo del webhook originado por Actions.
