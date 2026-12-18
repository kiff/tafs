// This browser's name for itself (`device_name`), as each computer names itself: its browser and system, at most 64
// characters. It's the device's own label in Devices, never a word of the app's.

export function browserName(ua = "") {
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return (os ? `${browser} · ${os}` : browser).slice(0, 64);
}
