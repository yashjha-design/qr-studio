// QR Studio for Canva. Drop this into a Canva Apps SDK starter project (see README.md).
// Uses the same core as the web app: content types, patterns, corners, colors and the "Scan me" frame.
import React, { useMemo, useState } from "react";
import {
  Alert, Button, ColorSelector, FormField, MultilineInput, Rows, Select, Text, TextInput, Title,
} from "@canva/app-ui-kit";
import { upload } from "@canva/asset";
import { addElementAtPoint } from "@canva/design";
import qrcode from "qrcode-generator";
import QRCore from "./qr-core";

QRCore.engine = qrcode;

type Style = Record<string, any>;

function svgToPngDataUrl(svg: string, w: number, h: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d")!.drawImage(img, 0, 0, w, h);
      resolve(c.toDataURL("image/png"));
    };
    img.onerror = () => reject(new Error("Could not draw the code"));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
}

export const App = () => {
  const [type, setType] = useState("link");
  const [data, setData] = useState<Record<string, any>>(QRCore.defaults("link"));
  const [style, setStyle] = useState<Style>(QRCore.styleFill({}));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const def = QRCore.typeById(type);
  const built = QRCore.build(type, data);
  const ready = !built.empty && Object.keys(built.errors).length === 0;

  const preview = useMemo(() => {
    if (!ready) return null;
    try { return QRCore.render(built.text, style, { px: 240 }); } catch { return null; }
  }, [built.text, ready, style]);

  const warnings = QRCore.styleWarnings(style);
  const set = (k: string, v: any) => setStyle((s) => ({ ...s, [k]: v }));

  const add = async () => {
    if (!preview) return;
    setBusy(true); setError("");
    try {
      const r = QRCore.render(built.text, style, { px: 1200 });
      const url = await svgToPngDataUrl(r.svg, 1200, Math.round(1200 * r.H / r.W));
      const thumb = await svgToPngDataUrl(r.svg, 240, Math.round(240 * r.H / r.W));
      const asset = await upload({ type: "image", mimeType: "image/png", url, thumbnailUrl: thumb, aiDisclosure: "none" });
      await addElementAtPoint({ type: "image", ref: asset.ref, altText: { text: "QR code: " + def.label, decorative: false } });
    } catch (e: any) {
      setError(e?.message || "Could not add the code");
    } finally { setBusy(false); }
  };

  return (
    <div style={{ padding: "16px" }}>
      <Rows spacing="2u">
        <Title size="small">QR code</Title>
        <FormField label="Code opens" value={type} control={(props) => (
          <Select {...props} stretch options={QRCore.TYPES.map((t: any) => ({ value: t.id, label: t.label }))}
            onChange={(v: string) => { setType(v); setData(QRCore.defaults(v)); }} />
        )} />
        {def.fields.filter((f: any) => !f.show || f.show(data)).map((f: any) => (
          <FormField key={f.k} label={f.label} value={data[f.k]} error={data[f.k] ? built.errors[f.k] : undefined}
            control={(props) => f.type === "select"
              ? <Select {...props} stretch options={f.options.map((o: string[]) => ({ value: o[0], label: o[1] }))} onChange={(v: string) => setData({ ...data, [f.k]: v })} />
              : f.type === "textarea"
                ? <MultilineInput {...props} onChange={(v: string) => setData({ ...data, [f.k]: v })} />
                : <TextInput {...props} type={f.type === "password" ? "password" : "text"} onChange={(v: string) => setData({ ...data, [f.k]: v })} />} />
        ))}

        <FormField label="Pattern" value={style.dots} control={(props) => (
          <Select {...props} stretch options={QRCore.SHAPES.dots.map((o: string[]) => ({ value: o[0], label: o[1] }))} onChange={(v: string) => set("dots", v)} />
        )} />
        <FormField label="Corners" value={style.outer} control={(props) => (
          <Select {...props} stretch options={QRCore.SHAPES.outer.map((o: string[]) => ({ value: o[0], label: o[1] }))}
            onChange={(v: string) => setStyle((s) => ({ ...s, outer: v, inner: v }))} />
        )} />
        <Rows spacing="1u">
          <Text size="small">Code color</Text>
          <ColorSelector color={style.fg} onChange={(c: string) => set("fg", c)} />
          <Text size="small">Background</Text>
          <ColorSelector color={style.bg} onChange={(c: string) => set("bg", c)} />
        </Rows>
        <FormField label="Frame" value={style.frame} control={(props) => (
          <Select {...props} stretch options={[
            { value: "none", label: "None" }, { value: "bottom", label: "Label below" },
            { value: "top", label: "Label above" }, { value: "badge", label: "Badge" }]}
            onChange={(v: string) => set("frame", v)} />
        )} />
        {style.frame !== "none" && (
          <FormField label="Label" value={style.label} control={(props) => (
            <TextInput {...props} maxLength={28} onChange={(v: string) => set("label", v)} />
          )} />
        )}

        {preview && <div style={{ display: "flex", justifyContent: "center" }} dangerouslySetInnerHTML={{ __html: preview.svg }} />}
        {warnings.map((w: any) => <Alert key={w.text} tone={w.level === "bad" ? "critical" : "warn"}>{w.text}</Alert>)}
        {error && <Alert tone="critical">{error}</Alert>}
        <Button variant="primary" stretch disabled={!preview || busy} loading={busy} onClick={add}>Add to design</Button>
      </Rows>
    </div>
  );
};
