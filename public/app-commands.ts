/** Every command the app has, collected by hand from the modules that bring them. */
import { browserCommands } from "./browser.tsx";
import type { CommandDef } from "./commands.ts";
import { keyCommands } from "./keyui.tsx";
import { MODULE_COMMANDS } from "./space/modules.tsx";
import { editorCommands } from "./text/editor.tsx";

export const APP_COMMANDS: readonly CommandDef[] = [...browserCommands, ...keyCommands, ...MODULE_COMMANDS, ...editorCommands];
