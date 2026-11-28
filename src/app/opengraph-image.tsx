import { ImageResponse } from "next/og";

export const alt = "There Is An App — Plain-language app discovery";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "72px",
          background: "linear-gradient(135deg, #09090b 0%, #18181b 100%)",
          color: "#fafafa",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            fontSize: 24,
            color: "#38bdf8",
            marginBottom: 20,
            fontWeight: 600,
          }}
        >
          There Is An App
        </div>
        <div
          style={{
            fontSize: 64,
            fontWeight: 700,
            lineHeight: 1.1,
            marginBottom: 24,
          }}
        >
          There is an app for that.
        </div>
        <div
          style={{
            fontSize: 28,
            color: "#a1a1aa",
            maxWidth: 880,
            lineHeight: 1.4,
          }}
        >
          Describe what you need in plain language. Get real apps, clear differences, and verified
          download links.
        </div>
      </div>
    ),
    { ...size }
  );
}
