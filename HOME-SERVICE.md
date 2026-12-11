# Branch `home-service`

This branch only changes the `Dockerfile`: it runs `home/lockdown_home.py` instead of the web app, so Cloudbase can
run the home service as a background worker on the Spectre node (on the home network). Code changes go to `main`;
merge `main` into this branch to update the worker.
