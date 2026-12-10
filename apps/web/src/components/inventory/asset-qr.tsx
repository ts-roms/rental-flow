'use client';

import { Button } from '@rentflow/ui';
import { Printer } from 'lucide-react';
import { create } from 'qrcode';
import { useMemo, useRef } from 'react';

const QUIET_ZONE = 4;

/** The dark modules of a QR code as one SVG path, a unit square per module. */
function qrPath(text: string): { path: string; size: number } | null {
  try {
    const { modules } = create(text, { errorCorrectionLevel: 'M' });
    let path = '';
    for (let row = 0; row < modules.size; row += 1) {
      for (let column = 0; column < modules.size; column += 1) {
        if (modules.get(row, column)) {
          path += `M${column + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`;
        }
      }
    }
    return { path, size: modules.size + QUIET_ZONE * 2 };
  } catch {
    // Text too long for a QR code; asset tags are far shorter, but a failure must not break the page.
    return null;
  }
}

/**
 * A QR code of an asset tag, for a label on the item. Printing shows the label
 * alone: see the `data-print-only` rules in globals.css.
 */
export function AssetQr({ assetTag, caption }: { assetTag: string; caption: string }) {
  const label = useRef<HTMLDivElement>(null);
  const code = useMemo(() => qrPath(assetTag), [assetTag]);

  function print() {
    const element = label.current;
    if (!element) return;
    element.setAttribute('data-print-only', '');
    window.addEventListener('afterprint', () => element.removeAttribute('data-print-only'), {
      once: true,
    });
    window.print();
  }

  if (!code) {
    return <p className="text-sm text-muted-foreground">This tag is too long for a QR code.</p>;
  }

  return (
    <div className="flex flex-col items-center gap-3">
      {/* Always dark on white, whatever the theme: scanners need the contrast. */}
      <div
        ref={label}
        className="flex flex-col items-center gap-1 rounded-md bg-white p-3 text-center text-black"
      >
        <svg
          role="img"
          aria-label={`QR code for asset tag ${assetTag}`}
          viewBox={`0 0 ${code.size} ${code.size}`}
          shapeRendering="crispEdges"
          className="size-40"
        >
          <rect width={code.size} height={code.size} fill="#ffffff" />
          <path d={code.path} fill="#000000" />
        </svg>
        <span className="font-mono text-sm font-semibold">{assetTag}</span>
        <span className="max-w-40 text-xs">{caption}</span>
      </div>
      <Button variant="outline" size="sm" onClick={print}>
        <Printer aria-hidden="true" />
        Print label
      </Button>
    </div>
  );
}
