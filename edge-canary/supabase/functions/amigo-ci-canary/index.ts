Deno.serve((request) => {
  if (request.method !== "GET") return new Response(null, {status: 405, headers: {Allow: "GET"}});
  return Response.json({probe: "amigo-ci-canary", revision: "native-edge-20261208-a"}, {
    headers: {"Cache-Control": "no-store"}
  });
});
