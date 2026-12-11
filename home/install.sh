#!/bin/sh
# Installs the Lockdown home service on this machine (spectre) as a systemd service that starts on boot.
# Run from this folder:  sudo sh install.sh
set -e
[ "$(id -u)" = 0 ] || { echo "Run with sudo: sudo sh install.sh"; exit 1; }
[ -f config.json ] || { echo "config.json is missing: copy config.example.json and fill in the token."; exit 1; }
USER_NAME="${SUDO_USER:-root}"
mkdir -p /opt/lockdown-home
cp lockdown_home.py config.json /opt/lockdown-home/
chown -R "$USER_NAME" /opt/lockdown-home
cat > /etc/systemd/system/lockdown-home.service <<UNIT
[Unit]
Description=Lockdown home service (WiZ lamp and socket at bedtime)
After=network-online.target
Wants=network-online.target

[Service]
User=$USER_NAME
WorkingDirectory=/opt/lockdown-home
ExecStart=/usr/bin/python3 /opt/lockdown-home/lockdown_home.py
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now lockdown-home
echo "Installed. Follow it with: journalctl -u lockdown-home -f"
