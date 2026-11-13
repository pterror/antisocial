/**
 * Checks a running relay from outside: `push N URL` puts a channel of N messages in it and prints
 * the channel's id; `count ID URL` prints how many items of that channel a new device can page
 * through. For testing installs, upgrades and restarts.
 */
import { Device } from "../src/device.ts";
import { page } from "../src/views.ts";
import { cast, channel, Loader } from "./load.ts";

const [command, arg, url] = process.argv.slice(2);
if (url === undefined || arg === undefined) throw new Error("usage: probe-relay push N URL | count ID URL");
if (command === "push") {
  const loader = new Loader();
  await loader.connect(url);
  const chan = channel(loader, cast(loader, 5), Number(arg));
  await loader.push();
  loader.close();
  console.log(chan);
} else {
  const device = new Device("probe");
  await device.connect(url);
  const me = device.makeBeing("probe");
  await device.fetch(arg, me);
  let n = 0;
  let after: string | undefined;
  for (;;) {
    const p = await page(device, me, arg, after, 200);
    n += p.ids.length;
    if (p.next === null) break;
    after = p.next;
  }
  device.close();
  console.log(JSON.stringify({ items: n, protocol: device.protocol }));
}
