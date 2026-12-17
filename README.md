# Better Together

## Deploy to Render

1. Push this project to a GitHub repository without secrets. `.env` is ignored, but an already tracked `.env` must first be removed from Git's index with `git rm --cached .env` (this leaves your local file in place). Rotate any credentials previously committed or shared.
2. In Render, choose **New + → Blueprint**, connect the repository, and apply the `render.yaml` Blueprint.
3. Enter values for `USER1_NAME`, `USER1_PASS`, `USER2_NAME`, and `USER2_PASS` when prompted. These are private environment variables; use strong, unique passwords.
4. Wait for the service to finish deploying, then open its `onrender.com` URL.

The existing Blueprint provisions a paid persistent disk at `/var/data`. Keep it until you have migrated and verified any existing data. Without MongoDB configured, the app continues using that disk (or local files when running on your computer).

## Set up MongoDB

1. Create a MongoDB Atlas cluster and database user with `readWrite` access to a database named `better_together`. Configure Atlas network access for your Render service and, if needed, your computer. Render outbound IPs may change unless you use a service with static outbound IPs. Use the narrowest access rules available and strong credentials.
2. Obtain the driver's connection string from Atlas. URL-encode special characters in the database user's username and password. Keep the complete string private; do not commit it or paste it into chat.
3. In Render's **Environment** settings, add `MONGODB_URI` with that connection string. Optionally add `MONGODB_DB` to use a different database name; it defaults to `better_together`. The app creates the `movies` and `story_entries` collections and their indexes automatically. You do not need to create collections yourself. Deploy the updated app.
4. For local use, set the same environment variables privately before running `npm start`. If local and Render use the same database, both see and change the same content. Without `MONGODB_URI`, local files are used instead and are separate from MongoDB.

Movies, ratings, reviews, story events, notes, photos, and uploaded image data are stored in MongoDB. Adding, editing, or deleting content updates MongoDB. An unavailable or invalid configured database prevents startup rather than silently switching to local files. Back up your MongoDB database independently; deleting an item also deletes its stored photo.

### Import existing files

Switching storage does **not** automatically copy existing content. To preserve it:

1. Stop making changes on the site and back up the existing `movies.json`, `story.json`, and `uploads` directory. On Render, these are on the persistent disk under `/var/data`; locally the JSON files are under `data` and uploads are under `public/uploads`, unless `DATA_DIR` is set.
2. Run the import **on the machine that has those files**, using the same `MONGODB_URI`, `MONGODB_DB`, and `DATA_DIR` intended for the site: `npm run migrate:mongo`. On Render, use the service's Shell with its persistent disk mounted. If the deployed app is already using MongoDB, do not add or delete anything until import is finished and verified.
3. The import copies entries and their local photos without deleting source files or overwriting database entries with the same IDs. It can be rerun after an interruption; entries already imported are skipped. Do not rerun it after deleting database entries unless you intend to restore them from the files. Missing referenced photos cause an error. If local and Render contain different content, import each source separately.
4. Restart or reload the site and verify movies, ratings, story entries, and photos before allowing changes or removing the disk. If an ID already existed in MongoDB, its existing database version remains unchanged.

MongoDB has a 16 MB document limit; photos uploaded through the site are resized in the browser. Ensure your database plan has enough storage for your photo collection.

## Movie and show lookup

The Add More page supports manual entry. To enable automatic title and year search, get an OMDb API key from [OMDb](https://www.omdbapi.com/apikey.aspx) and set `OMDB_API_KEY` to the key in Render's **Environment** settings, or in your local `.env` (for example, `OMDB_API_KEY=your_key_here`). An OMDb example URL containing `apikey` also works; the example's movie ID is ignored. Restart the app after changing its environment. Search, choose a result, and review or edit the filled-in details before saving. Search needs an internet connection.

Movie and show cards display each person's rating. Select a card to view its details, add a star rating and thoughts, edit it, or delete it. In the edit form, Enter saves and Shift+Enter adds a new line in the plot.

Watched dates are optional. Enter `YYYY`, `YYYY-MM`, or `YYYY-MM-DD` for a movie's watched date or a show's start and finish dates. A show without a finish date is shown as ongoing. When editing a show with a previously saved watched date, you can choose to use it as its start or finish date; otherwise it is kept unassigned.

On Our Story, open a photo to download it or edit its caption, date, and framing. Drag the preview or use the position and zoom controls. Downloads contain the full stored image, not just the framed view, and use the caption and date as their filename (for example, `The-Caption_01-03-2025.jpg`).

Select **Show timeline** to see dated circles. Select a circle to open or close its memory, then select the memory for its full story, photos, and editing. Use **Include collection photos** to add standalone photo circles; photos already used in a memory are not duplicated. Circles on the same date share one preview: choosing another switches it, and **Open all memories** opens one per date. Preview photos cycle automatically; use the arrows to browse or pause the slideshow. Automatic playback starts paused when reduced motion is enabled. Use the timeline controls to open or hide all memories or close the timeline. When adding or editing a moment, search existing photos by caption and filter them by date or group, and/or upload new ones; uploads also appear in All with the moment's title as their caption and its date. Removing a linked photo from a moment does not delete it from the collection. Original photos on older moments remain available and can be hidden or shown while editing.

The photo collection's **All** tab contains every photo. Use **New Group** to create an album, then choose **Add or remove photos** to organize existing pictures; search by caption or filter by date and group. Photos can belong to multiple groups. You can also choose groups when adding or editing a photo. Removing a photo from a group or deleting a group does not delete the photo from All.

Notes and letters remain hidden until the other person pulls them. Previously saved notes without a pull date also start in the jar. Pulled keepsakes show their written date and their pull date (recorded in UTC); deleting one removes its contents but preserves its contribution to the lifetime pull counter. Select **Show jar fullness** for an estimate of the whole jar and of the notes available to each person; fewer than 10 are counted exactly.

For local development, create a `.env` file with your settings and run `npm start`.
