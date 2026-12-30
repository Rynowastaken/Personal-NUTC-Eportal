// Pure appearance functions extracted from public/theme.js. No server requests,
 // auth code or shared/private preferences are included in this static demo.
  const defaults = ["#f0a8c8", "#e8b86d", "#51314a", "#f07178", "#151018"];
  const defaultSettings = {
    colorScheme: "tonalSpot",
    colorfulness: 1,
    brightness: 1,
    backgroundBrightness: 100,
    backgroundBlur: 0,
  };
  const colorSchemes = {
    content: { name: "Content", chroma: 1, hueOffsets: [0, 0, 0] },
    expressive: { name: "Expressive", chroma: 1.15, hueOffsets: [0, 75, 35] },
    fidelity: { name: "Fidelity", chroma: 1.05, hueOffsets: [0, 0, 0] },
    monochrome: { name: "Monochrome", chroma: 0, hueOffsets: [0, 0, 0] },
    neutral: { name: "Neutral", chroma: 0.16, hueOffsets: [0, 0, 0], chromaLimit: 0.035 },
    tonalSpot: { name: "Tonal Spot", chroma: 0.72, hueOffsets: [0, 0, 0], chromaLimit: 0.14 },
    vibrant: { name: "Vibrant", chroma: 1.5, hueOffsets: [0, 0, 0], chromaFloor: 0.12 },
    rainbow: { name: "Rainbow", chroma: 1.2, hueOffsets: [0, 110, 220], chromaFloor: 0.1 },
    fruitSalad: { name: "Fruit Salad", chroma: 1.25, hueOffsets: [-50, 50, 0], chromaFloor: 0.09 },
  };
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  function hexToRgb(hex) {
    const value = String(hex || "").replace("#", "");
    const normalized =
      value.length === 3
        ? value.split("").map((char) => char + char).join("")
        : value.padEnd(6, "0").slice(0, 6);

    return {
      r: Number.parseInt(normalized.slice(0, 2), 16) || 0,
      g: Number.parseInt(normalized.slice(2, 4), 16) || 0,
      b: Number.parseInt(normalized.slice(4, 6), 16) || 0,
    };
  }

  function rgbToHex(r, g, b) {
    return (
      "#" +
      [r, g, b]
        .map((value) =>
          Math.round(clamp(Number(value) || 0, 0, 255))
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")
    );
  }

  function hexToRgba(hex, alpha) {
    const { r, g, b } = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function srgbToLinear(channel) {
    const value = channel / 255;
    return value <= 0.04045
      ? value / 12.92
      : ((value + 0.055) / 1.055) ** 2.4;
  }

  function rgbToOklab(r, g, b) {
    const red = srgbToLinear(r);
    const green = srgbToLinear(g);
    const blue = srgbToLinear(b);
    const l = 0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue;
    const m = 0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue;
    const s = 0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue;
    const lRoot = Math.cbrt(l);
    const mRoot = Math.cbrt(m);
    const sRoot = Math.cbrt(s);
    const lightness =
      0.2104542553 * lRoot +
      0.793617785 * mRoot -
      0.0040720468 * sRoot;
    const a =
      1.9779984951 * lRoot -
      2.428592205 * mRoot +
      0.4505937099 * sRoot;
    const labB =
      0.0259040371 * lRoot +
      0.7827717662 * mRoot -
      0.808675766 * sRoot;
    const chroma = Math.hypot(a, labB);
    const hue = (Math.atan2(labB, a) * 180) / Math.PI;

    return {
      lightness,
      a,
      b: labB,
      chroma,
      hue: (hue + 360) % 360,
    };
  }

  function linearToSrgb(channel) {
    const value =
      channel <= 0.0031308
        ? 12.92 * channel
        : 1.055 * channel ** (1 / 2.4) - 0.055;
    return clamp(value * 255, 0, 255);
  }

  function oklchToHex(lightness, chroma, hue) {
    const radians = (hue * Math.PI) / 180;
    const a = chroma * Math.cos(radians);
    const labB = chroma * Math.sin(radians);
    const lRoot = lightness + 0.3963377774 * a + 0.2158037573 * labB;
    const mRoot = lightness - 0.1055613458 * a - 0.0638541728 * labB;
    const sRoot = lightness - 0.0894841775 * a - 1.291485548 * labB;
    const l = lRoot ** 3;
    const m = mRoot ** 3;
    const s = sRoot ** 3;

    return rgbToHex(
      linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    );
  }

  function relativeLuminance(hex) {
    const { r, g, b } = hexToRgb(hex);
    return (
      0.2126 * srgbToLinear(r) +
      0.7152 * srgbToLinear(g) +
      0.0722 * srgbToLinear(b)
    );
  }

  function contrastRatio(first, second) {
    const a = relativeLuminance(first);
    const b = relativeLuminance(second);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }

  function readableText(background) {
    return contrastRatio("#17121b", background) >= 4.5
      ? "#17121b"
      : "#fff8fc";
  }

  function ensureColorContrast(
    color,
    background = "#17121b",
    minimumRatio = 4.5,
  ) {
    if (contrastRatio(color, background) >= minimumRatio) return color;

    const { r, g, b } = hexToRgb(color);
    const lab = rgbToOklab(r, g, b);

    for (
      let lightness = lab.lightness + 0.015;
      lightness <= 0.94;
      lightness += 0.015
    ) {
      const candidate = oklchToHex(lightness, lab.chroma, lab.hue);
      if (contrastRatio(candidate, background) >= minimumRatio) {
        return candidate;
      }
    }

    return color;
  }

  function colorDistance(first, second) {
    return Math.hypot(
      first.lightness - second.lightness,
      first.a - second.a,
      first.b - second.b,
    );
  }

  function hueDistance(first, second) {
    const difference = Math.abs(first - second);
    return Math.min(difference, 360 - difference);
  }

  function mix(first, second, amount) {
    const a = hexToRgb(first);
    const b = hexToRgb(second);
    return rgbToHex(
      a.r * (1 - amount) + b.r * amount,
      a.g * (1 - amount) + b.g * amount,
      a.b * (1 - amount) + b.b * amount,
    );
  }

  function normalizeColorScheme(value) {
    return Object.hasOwn(colorSchemes, value)
      ? value
      : defaultSettings.colorScheme;
  }

  function normalizeThemeFactor(value) {
    return clamp(Number(value) || 1, 0.5, 1.5);
  }

  function normalizeBackgroundBrightness(value) {
    const numeric = Number(value);
    return Number.isFinite(numeric)
      ? clamp(Math.round(numeric / 5) * 5, 0, 200)
      : defaultSettings.backgroundBrightness;
  }

  function normalizeBackgroundBlur(value) {
    const numeric = Number(value);
    return Number.isFinite(numeric)
      ? clamp(Math.round(numeric / 5) * 5, 0, 100)
      : defaultSettings.backgroundBlur;
  }

  function normalizeSettings(settings = {}) {
    return {
      colorScheme: normalizeColorScheme(settings.colorScheme),
      colorfulness: normalizeThemeFactor(settings.colorfulness),
      brightness: normalizeThemeFactor(settings.brightness),
      backgroundBrightness: normalizeBackgroundBrightness(
        settings.backgroundBrightness ?? defaultSettings.backgroundBrightness,
      ),
      backgroundBlur: normalizeBackgroundBlur(
        settings.backgroundBlur ?? defaultSettings.backgroundBlur,
      ),
    };
  }

  function paletteForScheme(
    source,
    settings = defaultSettings,
  ) {
    const normalized = normalizeSettings(settings);
    const mode = colorSchemes[normalized.colorScheme];
    const palette =
      Array.isArray(source) && source.length >= 5 ? source : defaults;
    const chromaFactor = normalized.colorfulness;
    const lightnessOffset = (normalized.brightness - 1) * 0.18;

    const generated = palette.map((color, index) => {
      if (index === 3) return color;

      const { r, g, b } = hexToRgb(color);
      const lab = rgbToOklab(r, g, b);
      const roleIndex = Math.min(index, 2);
      const hue =
        (lab.hue + mode.hueOffsets[roleIndex] + 360) % 360;
      let chroma = lab.chroma * mode.chroma * chromaFactor;

      if (mode.chromaFloor && lab.chroma >= 0.025) {
        chroma = Math.max(
          chroma,
          mode.chromaFloor * chromaFactor,
        );
      }

      if (mode.chromaLimit !== undefined) {
        chroma = Math.min(
          chroma,
          mode.chromaLimit * chromaFactor,
        );
      }

      if (index === 4) chroma *= 0.55;

      return oklchToHex(
        clamp(lab.lightness + lightnessOffset, 0.2, 0.94),
        chroma,
        hue,
      );
    });

    generated[0] = ensureColorContrast(
      generated[0],
      "#1a141f",
      4.5,
    );
    generated[1] = ensureColorContrast(generated[1]);
    return generated;
  }

  function extractPaletteFromImage(image) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const size = 96;
    const scale = Math.min(1, size / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

    const pixels = ctx.getImageData(
      0,
      0,
      canvas.width,
      canvas.height,
    ).data;
    const buckets = new Map();
    let sampledPixels = 0;

    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      const a = pixels[i + 3];
      if (a < 160) continue;

      const key = (((r / 24) | 0) << 10) | (((g / 24) | 0) << 5) | ((b / 24) | 0);
      const current = buckets.get(key) || {
        r: 0,
        g: 0,
        b: 0,
        count: 0,
      };

      current.r += r;
      current.g += g;
      current.b += b;
      current.count += 1;
      buckets.set(key, current);
      sampledPixels += 1;
    }

    if (!sampledPixels || !buckets.size) {
      return [...defaults];
    }

        const candidates = [...buckets.values()]
          .map((bucket) => {
            const r = bucket.r / bucket.count;
            const g = bucket.g / bucket.count;
            const b = bucket.b / bucket.count;

            return {
              color: rgbToHex(r, g, b),
              population: bucket.count / sampledPixels,
              ...rgbToOklab(r, g, b),
            };
          })
          .filter((candidate) => candidate.population >= 0.0005)
          .sort((first, second) => second.population - first.population);

        const chromatic = candidates.filter(
          (candidate) =>
            candidate.chroma >= 0.035 &&
            candidate.lightness >= 0.18 &&
            candidate.lightness <= 0.93,
        );

        function choose(
          pool,
          score,
          selected = [],
          minimumDistance = 0.085,
        ) {
          return pool
            .filter((candidate) =>
              selected.every(
                (color) =>
                  colorDistance(candidate, color) >= minimumDistance,
              ),
            )
            .map((candidate) => ({
              candidate,
              score: score(candidate),
            }))
            .sort((first, second) => second.score - first.score)[0]?.candidate;
        }

        let primary = choose(
          chromatic.filter(
            (candidate) =>
              candidate.lightness >= 0.4 &&
              candidate.lightness <= 0.86,
          ),
          (candidate) => {
            const lightnessFit =
              1 - Math.min(0.6, Math.abs(candidate.lightness - 0.66));
            return (
              candidate.chroma ** 1.45 *
              candidate.population ** 0.22 *
              lightnessFit
            );
          },
        );

        if (!primary) {
          primary = choose(
            candidates.filter(
              (candidate) =>
                candidate.lightness >= 0.3 &&
                candidate.lightness <= 0.88,
            ),
            (candidate) =>
              candidate.population * (0.25 + candidate.chroma),
          );
        }

        let accent =
          primary &&
          choose(
            chromatic.filter(
              (candidate) =>
                candidate.lightness >= 0.3 &&
                candidate.lightness <= 0.9,
            ),
            (candidate) => {
              const separation =
                0.25 +
                1.5 *
                  Math.min(
                    1,
                    hueDistance(candidate.hue, primary.hue) / 90,
                  );
              const brightnessFit =
                1 -
                Math.min(0.55, Math.abs(candidate.lightness - 0.7));
              return (
                candidate.chroma ** 1.15 *
                candidate.population ** 0.14 *
                separation *
                brightnessFit
              );
            },
            [primary],
            0.1,
          );

        let secondary =
          primary &&
          choose(
            chromatic.filter(
              (candidate) =>
                candidate.lightness >= 0.2 &&
                candidate.lightness <= 0.58,
            ),
            (candidate) =>
              (0.2 + candidate.chroma) *
              candidate.population ** 0.38 *
              (1.1 - candidate.lightness),
            [primary, ...(accent ? [accent] : [])],
            0.075,
          );

        const primaryColor = primary?.color || defaults[0];
        const primaryLab =
          primary ||
          rgbToOklab(...Object.values(hexToRgb(primaryColor)));

        if (!accent) {
          accent = {
            color: defaults[1],
            ...rgbToOklab(...Object.values(hexToRgb(defaults[1]))),
          };
        }

        if (!secondary) {
          const derived = mix(
            primaryColor,
            "#17121b",
            primaryLab.lightness < 0.52 ? 0.35 : 0.62,
          );
          secondary = {
            color: derived,
            ...rgbToOklab(...Object.values(hexToRgb(derived))),
          };
        }

        const neutral = choose(
          candidates.filter(
            (candidate) =>
              candidate.lightness >= 0.72 &&
              candidate.lightness <= 0.96,
          ),
          (candidate) =>
            candidate.population * (1.1 - Math.min(candidate.chroma, 0.3)),
          [primaryLab, accent, secondary],
          0.06,
        );

        return [
          primaryColor,
          accent.color,
          secondary.color,
          defaults[3],
          neutral?.color || defaults[4],
        ];
  }

  function extractPalette(dataUrl) {
    return new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve(extractPaletteFromImage(image));
      image.onerror = () => resolve([...defaults]);
      image.src = dataUrl;
    });
  }

  function prepareBackground(dataUrl) {
    return new Promise((resolve) => {
      const image = new Image();

      image.onload = () => {
        const maxSize = 1280;
        const scale = Math.min(
          1,
          maxSize / Math.max(image.width, image.height),
        );
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const palette = extractPaletteFromImage(image);
        resolve({
          prepared: canvas.toDataURL("image/jpeg", 0.72),
          palette,
        });
      };

      image.onerror = () => resolve({ prepared: dataUrl, palette: null });
      image.src = dataUrl;
    });
  }


/** Apply the exact production's generated palette to a safe local DOM root. */
export function applyDemoPalette(root, source, settings) {
  const palette = paletteForScheme(source, settings);
  const [primary, accent, secondary, danger, neutral] = palette;
  const hover = accent || secondary || defaults[1];
  const tokens = {
    "--foreground":"#f7f1f6", "--demo-primary":primary, "--primary":primary,
    "--accent":accent, "--secondary":secondary, "--danger":danger, "--neutral":neutral,
    "--primary-soft":hexToRgba(primary,.14), "--primary-ring":hexToRgba(primary,.42),
    "--control-bg":primary, "--control-border":hexToRgba(primary,.72),
    "--control-text":readableText(primary), "--control-hover-bg":hover,
    "--control-hover-border":hexToRgba(hover,.78), "--control-hover-text":readableText(hover),
  };
  for(const [key,value] of Object.entries(tokens)) root.style.setProperty(key, value);
  return palette;
}
export {defaults, defaultSettings, colorSchemes, paletteForScheme, hexToRgba, readableText, extractPalette, prepareBackground, normalizeSettings};
