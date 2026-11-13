# postgres:18 base so pg_dump matches the server's major version exactly (a newer pg_dump can
# read an older server, never the reverse, and a mismatch fails at 03:00 with nobody watching).
FROM postgres:18-alpine
RUN apk add --no-cache age rclone curl tzdata
COPY backup.sh /usr/local/bin/backup.sh
RUN chmod +x /usr/local/bin/backup.sh \
 # 03:00 Europe/Madrid. Output goes to the container log (docker logs), not a file nobody reads.
 && echo '0 3 * * * /usr/local/bin/backup.sh > /proc/1/fd/1 2>&1' > /etc/crontabs/root
ENV TZ=Europe/Madrid
# crond in the foreground as PID 1, so `docker logs bjj-<env>-backup-1` shows every run.
CMD ["crond", "-f", "-l", "2"]
