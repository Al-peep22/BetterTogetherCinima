# Better Together

## Deploy to Render

1. Push this project to a GitHub repository. Do not commit `.env`; it is excluded by `.gitignore`.
2. In Render, choose **New + → Blueprint**, connect the repository, and apply the `render.yaml` Blueprint.
3. Enter values for `USER1_NAME`, `USER1_PASS`, `USER2_NAME`, and `USER2_PASS` when prompted. These are private environment variables; use strong, unique passwords.
4. Wait for the service to finish deploying, then open its `onrender.com` URL.

The Blueprint provisions a persistent disk at `/var/data` for the movie list, story entries, and uploaded photos. Persistent disks require a paid Render web service. The initial movie list is copied to the disk the first time the app starts.

## Movie and show lookup

The Add More page supports manual entry. To enable automatic title and year search, get an OMDb API key from [OMDb](https://www.omdbapi.com/apikey.aspx) and set `OMDB_API_KEY` to the key in Render's **Environment** settings, or in your local `.env` (for example, `OMDB_API_KEY=your_key_here`). An OMDb example URL containing `apikey` also works; the example's movie ID is ignored. Restart the app after changing its environment. Search, choose a result, and review or edit the filled-in details before saving. Search needs an internet connection.

On Our List, select a movie or show to view its details, add a star rating and thoughts, edit it, or delete it. In the edit form, Enter saves and Shift+Enter adds a new line in the plot.

For local development, create a `.env` file with your settings and run `npm start`.
