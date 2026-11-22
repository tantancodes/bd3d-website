import { useMemo } from 'react';
import { layoutLine } from '@/lib/editor/quadrat';

const EM = 1000;
/** Rendered line height in px, matching the Unicode hieroglyph lines of the reading panel. */
const HEIGHT = 40;

/**
 * Unicode hieroglyphs laid out as quadrats and drawn as SVG with the NewGardiner font.
 * Used for text written in the editor, which the subset composed font cannot shape.
 */
export default function ComposedHieroglyphs({ text, label }: { text: string; label: string }) {
  const line = useMemo(() => layoutLine(text), [text]);
  if (!line.signs.length) return null;
  const width = Math.max(line.width, 0.01) * EM;
  return (
    <svg
      className="composed-hieroglyphs"
      role="img"
      aria-label={`Hieroglyphic transcription: ${label}`}
      viewBox={`0 0 ${width} ${EM}`}
      width={(width / EM) * HEIGHT}
      height={HEIGHT}
    >
      {line.signs.map((sign, i) => (
        <text
          key={i}
          x={sign.x * EM - sign.box[0] * sign.scale}
          y={sign.y * EM + sign.box[3] * sign.scale}
          fontSize={EM * sign.scale}
        >
          {sign.char}
        </text>
      ))}
    </svg>
  );
}
