/** What the app hands modules for motion: one value, made here, matching the shapes modules declare. */
import { enterFacet, exitMount, moveFacet, settle } from "./list.ts";
import { origin, reduced } from "./motion.ts";
import { transitionWithin } from "./navigate.ts";

export type AppMotion = typeof motion;

export const motion = { reduced, origin, settle, enter: enterFacet, move: moveFacet, exit: exitMount, within: transitionWithin };
