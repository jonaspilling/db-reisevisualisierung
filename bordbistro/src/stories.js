// Geschichten hinter den Fahrten. Hier kannst du die Anlässe ändern oder ergänzen: je Fahrt ein Stichwort ("tag")
// und ein Satz ("line"), der auf der Karte (Fahrt anklicken, Strecke überfahren) und in der Statistik erscheint.
// Fahrten ohne Treffer bleiben ohne Geschichte (z. B. Augsburg, Bamberg, Innsbruck).
const has = (t, key) => t.p.start === key || t.p.ziel === key;

export function storyFor(t) {
  const hin = (key) => t.p.ziel === key;
  if (has(t, "Köln Hbf")) return { tag: "Karneval", line: hin("Köln Hbf") ? "Zum Karneval nach Köln" : "Zurück vom Karneval in Köln" };
  if (has(t, "Berlin Südkreuz")) return { tag: "1. Mai", line: hin("Berlin Südkreuz") ? "Zum 1. Mai nach Berlin" : "Zurück vom 1. Mai in Berlin" };
  if (has(t, "Lille Europe")) return { tag: "Lille", line: hin("Lille Europe") ? "Zu meiner Freundin ins Auslandssemester nach Lille" : "Zurück von meiner Freundin aus Lille" };
  if (has(t, "Frankfurt(Main)Hbf") && has(t, "München Hbf")) return { tag: "Pendeln", line: "Zwischen Uni und Zuhause" };
  return null;
}

// Reihenfolge der Kapitel "Warum ich unterwegs war" (nach dem ersten Datum im Jahr)
export const TAG_ORDER = ["Karneval", "1. Mai", "Pendeln", "Lille"];
