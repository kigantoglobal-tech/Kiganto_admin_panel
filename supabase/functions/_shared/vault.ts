// Integration tokens (P3-T01, docs/08 rule 2). A token lives in Supabase Vault under a name (integ_...).
// The runner reads it with public.sync_secret(run), which answers only the service role, and only for a run
// that holds its connection's lock. In here it is a Secret: it prints, logs and serialises as [secret], and
// a connector has to ask for the value (reveal, field) at the moment it builds a request header.
//
// One Vault secret per connection. A provider that needs several values (Google Ads: client_id,
// client_secret, refresh_token) stores one JSON object, read with field("refresh_token").
// Pure module: no Deno globals, no network.

const HIDDEN = "[secret]";

export class Secret {
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
  }

  /** The token itself. Only for a request header or a token request's body, never for a URL or a message. */
  reveal(): string {
    return this.#value;
  }

  /** One value of a JSON secret; undefined when the secret is not JSON or has no such text. */
  field(name: string): string | undefined {
    const value = this.#fields()[name];
    return typeof value === "string" && value !== "" ? value : undefined;
  }

  /** Is the token, or any text of 8 characters or more anywhere inside a JSON one, in this text? */
  appearsIn(text: string): boolean {
    const parts = [this.#value];
    const walk = (value: unknown) => {
      if (typeof value === "string") {
        if (value.length >= 8) parts.push(value);
      } else if (typeof value === "object" && value !== null) Object.values(value).forEach(walk);
    };
    walk(this.#fields());
    return parts.some((part) => part !== "" && text.includes(part));
  }

  #fields(): Record<string, unknown> {
    try {
      const parsed: unknown = JSON.parse(this.#value);
      return typeof parsed === "object" && parsed !== null
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  toString(): string {
    return HIDDEN;
  }
  toJSON(): string {
    return HIDDEN;
  }
  [Symbol.for("Deno.customInspect")](): string {
    return HIDDEN;
  }
  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return HIDDEN;
  }
}
