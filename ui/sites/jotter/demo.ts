/** Priya's notebook. She keeps one page of it with Tomek, who has it in his own. */
import type { Key } from "../../../client/index.ts";
import type { Block } from "../../blocks/blocks.ts";
import { DATABASE, DAY as DAY_OF, JOURNAL, LINK, makePage, NOTEBOOK } from "../../blocks/pages.ts";
import type { Person, SiteDemo } from "../../demoing.ts";

const block = (text: string, type = "text", checked = false): Block => ({ type, text, checked });

const demo: SiteDemo = async ({ people: { priya, tomek }, act, make }) => {
  const notebook = async (p: Person, name: string) => {
    const key = await make(p, "create_list", { name, style: "notes" });
    await act(p, "set_mine", { key: NOTEBOOK, value: key });
    return key;
  };
  const add = async (p: Person, into: Key, name: string, blocks: Block[] = [], style?: string) => {
    const { page, acts } = makePage(into, name, { blocks, ...(style === undefined ? {} : { style }) });
    for (const [name, args] of acts) await act(p, name, args);
    return page;
  };

  const notes = await notebook(priya, "notes");
  const projects = await add(priya, notes, "projects");
  const network = await add(priya, projects, "the antisocial network", ["every app is a view over the same things", "a post is one op, born in its place", "find out where it doesn't fit"].map((t) => block(t)));
  const ideas = await add(priya, network, "ideas pile", [block("stories that fade instead of vanishing?")]);
  const reading = await add(priya, notes, "to read", [
    block("papers", "heading-2"),
    block("that local-first paper tomek sent", "to-do", true),
    block("the CRDT survey dae keeps quoting", "to-do"),
    block("books", "heading-2"),
    block("The Frog Book", "numbered"),
    block("Small Networks", "numbered"),
    block("read slower than you think", "quote"),
  ]);
  const frogs = await add(priya, notes, "frogs (research)", [block("tree frogs: suction feet. dae was right")]);
  for (const [from, to] of [[network, ideas], [ideas, frogs], [reading, network], [frogs, network]] as const) await act(priya, "refer_to", { thing: from, target: to, how: LINK });
  const todo = await make(priya, "add_label", { place: notes, name: "todo" });
  for (const page of [ideas, reading]) await act(priya, "label_it", { thing: page, labels: [todo] });
  const journal = await add(priya, notes, "journal", [], JOURNAL);
  const today = new Date().toISOString().slice(0, 10);
  const daily = await add(priya, journal, today, [block("forum view done. it's the same as the comments view, which is the point"), block("ask tomek about the relay", "to-do")]);
  await act(priya, "set_detail", { thing: daily, label: DAY_OF, value: today });
  const books = await add(priya, notes, "books 📚", [], DATABASE);
  for (const [i, name] of ["author", "status"].entries()) await act(priya, "set_field", { place: books, name, rank: String(i) });
  for (const [title, author, status] of [["The Frog Book", "M. Okonkwo", "reading"], ["Ponds of Northern Europe", "H. Lindqvist", "done"], ["Small Networks", "R. Abara", "want to read"]] as const) {
    const book = await add(priya, books, title);
    for (const [label, value] of [["author", author], ["status", status]] as const) await act(priya, "set_detail", { thing: book, label, value });
  }
  await add(priya, notes, "template: weekly review", ["what went well", "what didn't", "next week"].map((t) => block(t, "heading-3")));

  const ponds = await notebook(tomek, "pond book");
  await add(tomek, ponds, "eleven frogs", [block("behind the retail park, at dusk")]);
  for (const what of ["see", "write"]) await act(priya, "allow", { thing: frogs, act: what, stand: "self", who: tomek.key });
  await act(tomek, "put", { thing: frogs, place: ponds, shares: false });

  return { notebook: notes, projectsPage: projects, networkPage: network, ideasPage: ideas, readingPage: reading, frogsPage: frogs, journalPage: journal, dailyPage: daily, booksPage: books, pondNotebook: ponds };
};

export default demo;
