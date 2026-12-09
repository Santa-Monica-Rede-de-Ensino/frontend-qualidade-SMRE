const REFRESH_COOKIE_NAME = 'refresh_token';
const REFRESH_COOKIE_PATH = '/api/v1';

function refreshCookieOptions(config, expires) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: REFRESH_COOKIE_PATH,
    ...(expires ? { expires } : {}),
  };
}

module.exports = { REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH, refreshCookieOptions };
