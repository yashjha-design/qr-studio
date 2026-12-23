// QR Studio for Figma. The panel (ui.html) is the same maker as the web app.
// This side adds the code to the page and keeps saved styles and history in Figma's local storage.
figma.showUI(__html__, { width: 420, height: 720, title: 'QR Studio' });

var STORE_KEY = 'qrstudio.v1';

function hexToRgb(hex) {
  var h = String(hex || '#000000').replace('#', '');
  if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
  var n = parseInt(h, 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

figma.ui.onmessage = async function (msg) {
  if (!msg || !msg.type) return;

  if (msg.type === 'load-store') {
    var data = await figma.clientStorage.getAsync(STORE_KEY);
    figma.ui.postMessage({ type: 'store', data: data || null });
    return;
  }

  if (msg.type === 'save-store') {
    try { await figma.clientStorage.setAsync(STORE_KEY, msg.data); }
    catch (e) { figma.notify('Could not save. Figma storage is full.'); }
    return;
  }

  if (msg.type === 'insert') {
    var node = figma.createNodeFromSvg(msg.svg);
    node.name = msg.name || 'QR code';
    var k = msg.px / msg.W; // viewBox units -> px

    if (msg.logo && msg.logo.box) {
      var b = msg.logo.box;
      var bytes = figma.base64Decode(msg.logo.dataUrl.split(',')[1]);
      var rect = figma.createRectangle();
      rect.name = 'Logo';
      rect.resize(b.w * k, b.h * k);
      rect.x = b.x * k; rect.y = b.y * k;
      rect.fills = [{ type: 'IMAGE', imageHash: figma.createImage(bytes).hash, scaleMode: 'FIT' }];
      node.appendChild(rect);
    }

    if (msg.label && msg.label.text) {
      var font = { family: 'Inter', style: 'Bold' };
      await figma.loadFontAsync(font);
      var t = figma.createText();
      t.name = 'Label';
      t.fontName = font;
      t.characters = msg.label.text;
      t.fontSize = msg.label.fs * k;
      t.textAlignHorizontal = 'CENTER';
      t.fills = [{ type: 'SOLID', color: hexToRgb(msg.label.color) }];
      node.appendChild(t);
      t.x = msg.label.x * k - t.width / 2;
      t.y = msg.label.y * k - t.height / 2;
    }

    var c = figma.viewport.center;
    node.x = Math.round(c.x - node.width / 2);
    node.y = Math.round(c.y - node.height / 2);
    figma.currentPage.appendChild(node);
    figma.currentPage.selection = [node];
    figma.viewport.scrollAndZoomIntoView([node]);
    figma.ui.postMessage({ type: 'inserted' });
    figma.notify('QR code added');
  }
};
