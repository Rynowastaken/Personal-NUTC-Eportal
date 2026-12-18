import crypto from "node:crypto";
import {
  createRemoteJWKSet,
  jwtVerify,
} from "jose";

const TOKEN_CACHE_MAX = 64;
const TOKEN_CACHE_TTL_MS = 30_000;

function normalizeTeamDomain(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";

  if (/^https?:\/\//i.test(raw)) {
    return new URL(raw).origin;
  }

  const host = raw.includes(".")
    ? raw
    : `${raw}.cloudflareaccess.com`;

  return `https://${host.replace(/\/$/, "")}`;
}

function normalizeAudiences(value) {
  return String(value || "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function wantsHtml(req) {
  if (!["GET", "HEAD"].includes(String(req.method || "").toUpperCase())) {
    return false;
  }

  const accept = String(req.headers.accept || "");
  return !accept || accept.includes("text/html") || accept.includes("*/*");
}

export function createCloudflareAccessGuard({
  enforce = false,
  teamDomain = "",
  audience = "",
} = {}) {
  const normalizedTeamDomain = normalizeTeamDomain(teamDomain);
  const audiences = normalizeAudiences(audience);
  const configured = Boolean(
    normalizedTeamDomain && audiences.length,
  );
  const enabled = Boolean(enforce);

  if (enabled && !configured) {
    throw new Error(
      "CLOUDFLARE_ACCESS_ENFORCE=1 requires CLOUDFLARE_ACCESS_TEAM_DOMAIN and CLOUDFLARE_ACCESS_AUD.",
    );
  }

  const jwks = configured
    ? createRemoteJWKSet(
        new URL(
          `${normalizedTeamDomain}/cdn-cgi/access/certs`,
        ),
      )
    : null;
  const tokenCache = new Map();

  async function verify(req) {
    if (!enabled) {
      return {
        ok: true,
        enforced: false,
        payload: null,
      };
    }

    const token = String(
      req.headers["cf-access-jwt-assertion"] || "",
    ).trim();

    if (!token) {
      return {
        ok: false,
        enforced: true,
        status: 401,
        code: "CF_ACCESS_MISSING",
        message: "Cloudflare Access authentication is required.",
      };
    }

    const now = Date.now();
    const tokenKey = crypto.createHash("sha256").update(token).digest("base64url");
    const cached = tokenCache.get(tokenKey);
    if (cached && cached.expiresAtMs > now) {
      return {
        ok: true,
        enforced: true,
        payload: cached.payload,
      };
    }
    if (cached) tokenCache.delete(tokenKey);

    try {
      const { payload } = await jwtVerify(token, jwks, {
        issuer: normalizedTeamDomain,
        audience:
          audiences.length === 1 ? audiences[0] : audiences,
      });

      const expMs = Number.isFinite(payload?.exp) ? payload.exp * 1000 : Infinity;
      const expiresAtMs = Math.min(expMs, now + TOKEN_CACHE_TTL_MS);
      if (expiresAtMs > now) {
        if (tokenCache.size >= TOKEN_CACHE_MAX) {
          tokenCache.delete(tokenCache.keys().next().value);
        }
        tokenCache.set(tokenKey, { payload, expiresAtMs });
      }

      return {
        ok: true,
        enforced: true,
        payload,
      };
    } catch (error) {
      return {
        ok: false,
        enforced: true,
        status: 401,
        code: "CF_ACCESS_INVALID",
        message: "Cloudflare Access session is invalid or expired.",
        cause: error?.message || String(error),
      };
    }
  }

  function publicInfo() {
    return {
      enabled,
      configured,
      teamDomain: normalizedTeamDomain || null,
      audienceCount: audiences.length,
    };
  }

  return {
    enabled,
    configured,
    verify,
    wantsHtml,
    publicInfo,
  };
}
