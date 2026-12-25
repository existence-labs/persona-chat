import { env } from "cloudflare:workers";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, expect, it, vi } from "vitest";
import { signedInUser } from "../src/server/auth";

const production = {
  ...env,
  MODE: "production" as const,
  ACCESS_TEAM_DOMAIN: "team.cloudflareaccess.com",
  ACCESS_AUD: "app",
};
const request = (token?: string) =>
  new Request("https://chat.example", {
    headers: token ? { "cf-access-jwt-assertion": token } : {},
  });

afterEach(() => vi.unstubAllGlobals());

it("refuses everyone until Access is set up", async () => {
  const unset = { ...production, ACCESS_AUD: "" };
  expect(await signedInUser(request("x"), unset)).toBeNull();
});

it("accepts only tokens that Access signed for this app", async () => {
  const good = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(good.publicKey)), kid: "1", alg: "RS256" };
  vi.stubGlobal("fetch", async () => Response.json({ keys: [jwk] }));
  const token = (key: CryptoKey, audience: string) =>
    new SignJWT({ email: "sam@example.com" })
      .setProtectedHeader({ alg: "RS256", kid: "1" })
      .setIssuer("https://team.cloudflareaccess.com")
      .setAudience(audience)
      .setExpirationTime("1h")
      .sign(key);

  const user = async (t?: string) => signedInUser(request(t), production);
  expect(await user(await token(good.privateKey, "app"))).toBe("sam");
  expect(await user(await token(good.privateKey, "another"))).toBeNull();
  expect(await user(await token(other.privateKey, "app"))).toBeNull();
  expect(await user()).toBeNull();
});
