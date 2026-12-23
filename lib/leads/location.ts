// Match a state only at the end of a locality, never inside a city or street name.
// Prefer longer suffixes so West Virginia cannot match a request for Virginia.
const states = Object.entries({
  AL: "ALABAMA", AK: "ALASKA", AZ: "ARIZONA", AR: "ARKANSAS", CA: "CALIFORNIA",
  CO: "COLORADO", CT: "CONNECTICUT", DE: "DELAWARE", DC: "DISTRICT OF COLUMBIA",
  FL: "FLORIDA", GA: "GEORGIA", HI: "HAWAII", ID: "IDAHO", IL: "ILLINOIS",
  IN: "INDIANA", IA: "IOWA", KS: "KANSAS", KY: "KENTUCKY", LA: "LOUISIANA",
  ME: "MAINE", MD: "MARYLAND", MA: "MASSACHUSETTS", MI: "MICHIGAN", MN: "MINNESOTA",
  MS: "MISSISSIPPI", MO: "MISSOURI", MT: "MONTANA", NE: "NEBRASKA", NV: "NEVADA",
  NH: "NEW HAMPSHIRE", NJ: "NEW JERSEY", NM: "NEW MEXICO", NY: "NEW YORK",
  NC: "NORTH CAROLINA", ND: "NORTH DAKOTA", OH: "OHIO", OK: "OKLAHOMA", OR: "OREGON",
  PA: "PENNSYLVANIA", RI: "RHODE ISLAND", SC: "SOUTH CAROLINA", SD: "SOUTH DAKOTA",
  TN: "TENNESSEE", TX: "TEXAS", UT: "UTAH", VT: "VERMONT", VA: "VIRGINIA",
  WA: "WASHINGTON", WV: "WEST VIRGINIA", WI: "WISCONSIN", WY: "WYOMING",
}).sort((a, b) => b[1].length - a[1].length);

function parseLocality(value: string) {
  const normalized = value.toUpperCase().replace(/\./g, "").replace(/\s+/g, " ").trim()
    .replace(/[, ]+(?:USA?|UNITED STATES(?: OF AMERICA)?)$/, "");
  const zip = normalized.match(/\b\d{5}(?:-\d{4})?$/)?.[0];
  const parts = (zip ? normalized.slice(0, -zip.length) : normalized)
    .split(",").map((part) => part.trim()).filter(Boolean);
  const tail = parts.pop() ?? "";
  for (const [state, name] of states) {
    for (const suffix of [state, name]) {
      if (tail === suffix) return { state, city: parts.pop() ?? "", zip };
      if (tail.endsWith(" " + suffix)) return { state, city: tail.slice(0, -suffix.length - 1), zip };
    }
  }
  return { state: "", city: tail, zip };
}

export function matchesLeadLocation(address: string | undefined, requested: string): boolean {
  if (!address?.trim() || !requested.trim()) return false;
  const target = parseLocality(requested);
  const actual = parseLocality(address);
  if (target.zip && target.zip !== actual.zip?.slice(0, target.zip.length)) return false;
  if (target.state && target.state !== actual.state) return false;
  if (target.city === "WASHINGTON" && target.state === "DC" && !actual.city) return true;
  return target.city ? target.city === actual.city : Boolean(target.state || target.zip);
}
