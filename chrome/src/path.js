// One id as one part of a path: "", "." and ".." would move the path once a server normalises it (an escaped "%2E%2E"
// normalises too), so they are refused before any request, as is anything that isn't a string.
export function pathPart(id) {
  if (id === "" || id === "." || id === ".." || typeof id !== "string") throw new RangeError("not an id");
  return encodeURIComponent(id);
}
