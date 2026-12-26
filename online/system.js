(() => {
  let s = null;
  try {
    s = localStorage.getItem("system");
  } catch {
    /* use the guess */
  }
  const ua = navigator.userAgent;
  globalThis.__system = ["win32", "darwin", "linux"].includes(s) ? s : /Windows/.test(ua) ? "win32" : /Mac/.test(ua) ? "darwin" : "linux";
})();
