import { NextResponse, type NextRequest } from "next/server";
import { checkUiRequest, tokenLandingPage, UI_TOKEN_COOKIE } from "@/lib/ui-guard";

export function middleware(req: NextRequest) {
  const url = req.nextUrl;
  const result = checkUiRequest(
    {
      method: req.method,
      pathname: url.pathname,
      host: req.headers.get("host"),
      origin: req.headers.get("origin"),
      secFetchSite: req.headers.get("sec-fetch-site"),
      contentType: req.headers.get("content-type"),
      cookieToken: req.cookies.get(UI_TOKEN_COOKIE)?.value ?? null,
      authorization: req.headers.get("authorization"),
      queryToken: url.searchParams.get("token"),
    },
    {
      loopback: process.env.ZERODAY_UI_LOOPBACK === "1",
      token: process.env.ZERODAY_UI_TOKEN,
      allowedHosts: process.env.ZERODAY_UI_ALLOWED_HOSTS,
    },
  );

  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error, code: "UI_GUARD" }, { status: result.status });
  }
  if (result.setTokenCookie) {
    // Move the token from the URL into an HttpOnly cookie, then load the page without it.
    // A page, not a redirect: middleware redirects need an absolute URL, and behind Docker
    // or a proxy only the browser knows the address it used. It also makes the next request
    // a same-site one, so the strict cookie is sent when the link was clicked elsewhere.
    const res = new NextResponse(tokenLandingPage(url.pathname, url.search), {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
    res.cookies.set(UI_TOKEN_COOKIE, url.searchParams.get("token")!, {
      httpOnly: true,
      sameSite: "strict",
      secure: url.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https",
      path: "/",
    });
    return res;
  }
  return NextResponse.next();
}

export const config = {
  // Only hashed static assets skip the guard. The image optimizer (/_next/image)
  // is not used by the Desk and stays behind the host / token check.
  matcher: ["/((?!_next/static|favicon.ico).*)"],
};
