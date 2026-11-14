/** Where a being's read position in a place is kept: the prop `read:<place>` of its prefs thing, its own private data. */
export const READ = "read:";

export const readPropOf = (place: string): string => `${READ}${place}`;
