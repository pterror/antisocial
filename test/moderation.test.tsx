/**
 * Moderation bundles over fakes of the shapes the module declares: each bundle is its primitives'
 * acts in order, made only once the confirmation it asks for says yes, and its outcome said.
 */
import { expect, test } from "bun:test";
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost/" });
// Bun has no DOM: every name the window has and the global scope lacks comes from happy-dom.
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;

const { render } = await import("solid-js/web");
const { moderation, decodeModeration } = await import("../public/space/modules/moderation.tsx");
type Action = import("../src/actions.ts").Action;
type Question = import("../public/confirm.tsx").Question;

const KICK = { label: "Kick", does: ["revoke-membership"], ask: "{name} can come back.", done: "Kicked {name}." };
const BAN = { label: "Ban", does: ["revoke-membership", "deny"], ask: "{name} can't come back.", done: "Banned {name}." };

async function settled(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

function drawn(answer: boolean, roles: readonly string[] = ["read", "write", "mod"]) {
  const acted: Action[] = [];
  const asked: Question[] = [];
  const host = document.createElement("div");
  document.body.append(host);
  const o = decodeModeration({ actions: [KICK, BAN, { label: "Demote", does: ["revoke-roles"] }] });
  const dispose = render(
    () =>
      moderation(o, {
        members: () => [{ id: "dae", name: "dae", roles }],
        space: () => "server",
        act: (a) => {
          acted.push(a);
          return Promise.resolve({ ok: true as const });
        },
        rolesOf: () => Promise.resolve(roles.filter((r) => r === "mod")),
        confirm: (q) => {
          asked.push(q);
          return Promise.resolve(answer);
        },
        name: () => "pond",
        isOpen: () => true,
        close: () => undefined,
        icon: () => document.createElement("i"),
      }).draw(),
    host,
  );
  const press = async (label: string) => {
    [...host.querySelectorAll("button")].find((b) => b.textContent === label)?.click();
    await settled();
  };
  return { acted, asked, host, press, stop: () => { dispose(); host.remove(); } };
}

const revoke = (role: string, deny = false): Action => ({ do: "revoke", scope: "server", principal: "dae", role, deny });

test("a bundle asks first, and a no makes no act", async () => {
  const m = drawn(false);
  await m.press("Ban");
  expect(m.asked.map((q) => [q.title, q.body, q.yes, q.grave])).toEqual([["Ban dae?", "dae can't come back.", "Ban", true]]);
  expect(m.acted).toEqual([]);
  m.stop();
});

test("each bundle is its primitives' acts, in order, and says what it did and what's kept", async () => {
  const m = drawn(true);
  await m.press("Kick");
  expect(m.acted).toEqual([revoke("write"), revoke("read")]);
  expect(m.host.querySelector(".remove-people-note")?.textContent).toBe("Kicked dae. They still hold mod here.");
  m.acted.length = 0;
  await m.press("Ban");
  expect(m.acted).toEqual([revoke("write"), revoke("read"), revoke("*", true)]);
  expect(m.host.querySelector(".remove-people-note")?.textContent).toBe("Banned dae.");
  m.acted.length = 0;
  await m.press("Demote");
  expect(m.acted).toEqual([revoke("mod")]);
  m.stop();
});

test("a primitive no one has is refused when the composition is loaded", () => {
  expect(() => decodeModeration({ actions: [{ label: "Smite", does: ["smite"] }] })).toThrow();
});
