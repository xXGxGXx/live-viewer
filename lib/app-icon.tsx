import { ImageResponse } from "next/og";

const BG = "#0c0d10";
const ACCENT = "#7ab0ff";
const DOT = "#7dcea0";

const SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "public, max-age=31536000, immutable",
  "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

export function AppIconMark({ maskable = false }: { maskable?: boolean }) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: BG,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          width: maskable ? "80%" : "100%",
          height: maskable ? "80%" : "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            width: "84%",
            height: "84%",
            background: ACCENT,
            borderRadius: "22%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div
            style={{
              width: "67%",
              height: "67%",
              background: BG,
              borderRadius: "19%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                width: "43%",
                height: "43%",
                background: DOT,
                borderRadius: "50%",
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export function renderAppIcon(size: number, maskable = false): ImageResponse {
  return new ImageResponse(<AppIconMark maskable={maskable} />, {
    width: size,
    height: size,
    headers: SECURITY_HEADERS,
  });
}
