/** connorbray.net and its subdomains (e.g. the identity.connorbray.net app icons), plus local dev. */
function allowedReferer(hostname: string): boolean {
	return (
		hostname === "connorbray.net" ||
		hostname.endsWith(".connorbray.net") ||
		hostname === "127.0.0.1" ||
		hostname === "localhost"
	);
}

/** Blocks hotlinking from other sites; requests without a Referer are allowed. */
export function forbiddenReferer(request: Request): boolean {
	const referer = request.headers.get("Referer");
	if (!referer) {
		return false;
	}
	return !URL.canParse(referer) || !allowedReferer(new URL(referer).hostname);
}
