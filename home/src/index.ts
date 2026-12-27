// The front door on Cloudflare. It checks who is asking, then passes the request to the home's storage object.
import { handle } from "./app.ts";
import type { Home } from "./app.ts";
import type { Env } from "./home.ts";
import { HEARS_WITH } from "./hear.ts";

export { HomeObject } from "./home.ts";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const stub = env.HOME.getByName("home");
    if (env.TEST_MEASURE && new URL(request.url).pathname === "/test/measure") return Response.json(await stub.measure());
    const home = {
      call: (name, ...args) => stub.call(name, args),
      own: (ask) => stub.ownWork(ask),
      updates: (ask) => stub.newVersions(ask),
      models: (now) => stub.models(now),
      live: (r, who) => stub.fetch(new Request(r.url, { headers: { Upgrade: r.headers.get("Upgrade") ?? "", "X-Live": who } })),
    } as Home;
    return handle(request, { password: env.HOME_PASSWORD ?? "", now: Date.now, alertsTo: env.TEST_ALERTS_TO,
      hear: env.AI && ((audio) => env.AI!.run(HEARS_WITH, { audio, task: "transcribe", vad_filter: true })) }, home);
  },
} satisfies ExportedHandler<Env>;
