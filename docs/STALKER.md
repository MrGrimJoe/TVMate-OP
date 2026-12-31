# Stalker / Ministra portals

TVMate speaks the portal protocol: `handshake` → `get_profile` → `get_genres` → `get_all_channels`, then
`create_link` **each time a channel is played**. Many portals hand out a placeholder command such as
`ffrt http://localhost/ch/4411`; the real, short-lived address only exists after `create_link`, so TVMate stores a
placeholder and resolves it at play time. Nothing short-lived is saved.

Movies are loaded with `type=vod` (`get_categories`, then `get_ordered_list` page by page, up to 1000 pages) and played
with `create_link&type=vod`. If that gives no address, TVMate lists the files inside the title
(`movie_id`, `season_id=0`, `episode_id=0`) and asks again with `/media/file_<id>.mpg`.

## Series

Shows come from `type=series`, or from the movie catalog marked `is_series=1`. Two layouts are handled:

- Each season row lists its episode numbers and one command; `create_link` gets `series=<number>`.
- Seasons and episodes are folders (`season_id`, then `episode_id`); the episode's file is looked up when it is played.

Refresh a portal source after updating so shows from the movie catalog are saved correctly.

## Device identity and login

A portal ties a MAC to the first device ID it receives, so TVMate sends a device ID and serial number only if you enter
them. Sources synced by earlier versions keep sending the generated ones; changing the MAC stops that. A username and
password are needed only when the portal asks.

## The browser limit

A portal identifies the device with a `Cookie: mac=00:1A:79:…` header. **Browsers do not allow a page to set the
Cookie header**, so a portal that insists on it cannot be reached directly from a web page. TVMate sends the MAC as a
query parameter too, which some middleware accepts, and says plainly what to do when the portal refuses:

Put a gateway in front of the portal that adds the cookie, and enter the *gateway's* address as the portal address.
For example with nginx:

```nginx
server {
  listen 443 ssl;
  server_name stalker-gw.example;
  location / {
    proxy_pass http://PORTAL_HOST;
    proxy_set_header Cookie "mac=00:1A:79:AB:CD:EF; stb_lang=en; timezone=Europe/London";
    add_header Access-Control-Allow-Origin "https://YOUR_TVMATE_ADDRESS" always;
    add_header Access-Control-Allow-Headers "Authorization, X-User-Agent" always;
    if ($request_method = OPTIONS) { return 204; }
  }
}
```

Run this only for a portal you are entitled to use. It is a per-person gateway, not an open proxy.

Use *Check connection* on the Add link screen to tell "portal down" from "blocked by CORS". An `http://` portal also
needs HTTPS in front (mixed content), which the same gateway provides.
