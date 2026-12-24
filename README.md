# Film diary

`letterboxd.json` is the site's full film diary: every Letterboxd diary entry since 2019, with ratings and reviews.

Letterboxd's RSS feed only holds the 10 latest entries, so the history is kept here. The **Refresh films** workflow on `main` checks the feed once a day and commits only when an entry was added, edited or deleted. Every deploy reads this file.

Don't delete this branch or merge it into `main`. To undo a bad change, revert the commit.
