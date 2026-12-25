/** The lists that `plugin.ts` makes of the directories. */
declare module "ui:modules" {
  const modules: import("./compose.tsx").Table;
  export default modules;
}
declare module "ui:sites" {
  const sites: Readonly<Record<string, import("./site.ts").Site>>;
  export default sites;
}
