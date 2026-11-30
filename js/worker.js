importScripts('engine.js');
self.onmessage = (e) => {
  const { id, img, params } = e.data;
  try { self.postMessage({ id, result: self.Ortho.draw(img, params) }); }
  catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
