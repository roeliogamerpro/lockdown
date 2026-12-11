# Branch home-service: the Lockdown home service as a Cloudbase background worker on the Spectre node.
# Settings come from environment variables: LOCKDOWN_TOKEN, WIZ_LAMPS, WIZ_PLUGS (comma-separated IPs).
FROM python:3.13-alpine
WORKDIR /app
COPY home/lockdown_home.py .
ENV PYTHONUNBUFFERED=1 LOCKDOWN_STATE=/tmp/lockdown-home-state.json
CMD ["python", "lockdown_home.py"]
