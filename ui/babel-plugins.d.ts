// Neither package ships types; both are a Babel preset or plugin, used only as an item of a config.
declare module "babel-preset-solid" {
  import type { PluginItem } from "@babel/core";
  const preset: PluginItem;
  export default preset;
}

declare module "@babel/plugin-syntax-typescript" {
  import type { PluginItem } from "@babel/core";
  const plugin: PluginItem;
  export default plugin;
}
