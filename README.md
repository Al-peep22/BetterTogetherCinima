# Our Movie Nights

## Deploy to Render

1. Push this project to a GitHub repository. Do not commit `.env`; it is excluded by `.gitignore`.
2. In Render, choose **New + → Blueprint**, connect the repository, and apply the `render.yaml` Blueprint.
3. Enter values for `USER1_NAME`, `USER1_PASS`, `USER2_NAME`, and `USER2_PASS` when prompted. These are private environment variables; use strong, unique passwords.
4. Wait for the service to finish deploying, then open its `onrender.com` URL.

The Blueprint provisions a persistent disk at `/var/data` for the movie list, story entries, and uploaded photos. Persistent disks require a paid Render web service. The initial movie list is copied to the disk the first time the app starts. Optional TMDB search can be enabled by adding `TMDB_API_KEY` in the service's **Environment** settings.

For local development, create a `.env` file with your settings and run `npm start`.
