import { module, none } from "../compose.tsx";
import { dayDivider } from "../modules/day-divider.tsx";

export default module({ decode: none, about: { label: "Day line", description: "A line with the day above the first item of each day.", places: "item", fields: {} }, make: () => dayDivider() });
