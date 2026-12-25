import { createRemoteJWKSet, jwtVerify } from "jose";

const LOCAL_MODES: Env["MODE"][] = ["development", "mock", "test"];

let keys: ReturnType<typeof createRemoteJWKSet> | undefined;

/**
 * The name of the signed-in person, or null if the request did not come
 * through Cloudflare Access. Every request spends money on models, so a
 * deployment without Access settings refuses them all.
 */
export async function signedInUser(
  request: Request,
  env: Env,
): Promise<string | null> {
  if (LOCAL_MODES.includes(env.MODE)) return "You";
  const settings = [env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD];
  if (settings.some((value) => !value || value === "unset")) {
    console.error("Set ACCESS_TEAM_DOMAIN and ACCESS_AUD. See the README.");
    return null;
  }
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) return null;
  const issuer = `https://${env.ACCESS_TEAM_DOMAIN.replace(/^https:\/\/|\/+$/g, "")}`;
  keys ??= createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience: env.ACCESS_AUD,
    });
    // Only the part before the @, because models see the name.
    return typeof payload.email === "string"
      ? payload.email.split("@")[0]!
      : "Guest";
  } catch {
    return null;
  }
}
