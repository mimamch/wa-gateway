# Changelog

## [5.3.0](https://github.com/mimamch/wa-gateway/compare/v5.2.0...v5.3.0) (2026-12-02)


### Features

* **account:** let users change their name ([69264cc](https://github.com/mimamch/wa-gateway/commit/69264ccac86cb8eea0f653e7f07aad266785ee3f))
* **inbox:** render WhatsApp text formatting and mentions ([a447a89](https://github.com/mimamch/wa-gateway/commit/a447a89145efd605a468f1613b31a6e48018bd75))
* **sessions:** copy session ID on click ([d95091f](https://github.com/mimamch/wa-gateway/commit/d95091ff62eec6fce2f61316fbc0333cd0bd98be))
* tell admins when a newer stable release is out ([f59ccec](https://github.com/mimamch/wa-gateway/commit/f59ccec1c124ec8f38128e5188be6d52d4bd4e4d))
* **users:** invite users with a link instead of a temporary password ([612ab3a](https://github.com/mimamch/wa-gateway/commit/612ab3a98a3925ca6aa494cc2a15dd8bdaa55507))
* **users:** limit members to the sessions they are given ([0eceea9](https://github.com/mimamch/wa-gateway/commit/0eceea9e27a0e1a8c610cd534ebc4a5ebe1b84b9))
* **users:** password reset links, sign-in lockout and Gravatar avatars ([459bb27](https://github.com/mimamch/wa-gateway/commit/459bb277b138733e404b3b3d7947b9bcde2269b2))


### Bug Fixes

* **release:** update branch triggers to include 'next' for pre-release testing ([3c3f458](https://github.com/mimamch/wa-gateway/commit/3c3f458f09ce147845a738a91dc2d4621080a87a))

## [5.2.0](https://github.com/mimamch/wa-gateway/compare/v5.1.0...v5.2.0) (2026-12-02)


### Features

* **media:** optionally store media in S3-compatible storage ([77aa5b9](https://github.com/mimamch/wa-gateway/commit/77aa5b9611f475e0ea508dfc094210a987dccb89))
* **media:** read media saved on disk before switching to S3 ([8a6e890](https://github.com/mimamch/wa-gateway/commit/8a6e890400431301fb9b85276876b63e40972a78))

## [5.1.0](https://github.com/mimamch/wa-gateway/compare/v5.0.1...v5.1.0) (2026-12-01)


### Features

* **api:** add validation for WhatsApp recipients and improve error handling ([1336e52](https://github.com/mimamch/wa-gateway/commit/1336e529b23df96b2226ab2d5f00d4cdfeefce33))


### Bug Fixes

* **sessions:** ensure proper layout and accessibility for session cards ([8612117](https://github.com/mimamch/wa-gateway/commit/86121172d3ef376217ab60babab7be61e8cda237))

## [5.0.1](https://github.com/mimamch/wa-gateway/compare/wa-gateway-v5.0.0...wa-gateway-v5.0.1) (2026-12-01)


### Bug Fixes

* **inbox:** use the full width for messages on large screens ([78e202c](https://github.com/mimamch/wa-gateway/commit/78e202c531c5f91f9a221e07716956dbe0095ded))
