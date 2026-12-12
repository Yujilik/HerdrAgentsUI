// node --import ./tests/setup.mjs …  maps the "herdr" import to the stub.
import { registerHooks } from "node:module";
const stub = new URL("./herdr-stub.mjs", import.meta.url).href;
registerHooks({ resolve(spec, ctx, next) { return spec === "herdr" ? { url: stub, shortCircuit: true } : next(spec, ctx); } });
