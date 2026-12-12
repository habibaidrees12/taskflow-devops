# ---------------------------------------------------------------------------
# Frontend: Nginx serving the static web UI and proxying /api to the backend.
# ---------------------------------------------------------------------------
FROM nginx:1.27-alpine
ARG APP_VERSION=dev
LABEL org.opencontainers.image.title="taskflow-frontend" \
      org.opencontainers.image.version="${APP_VERSION}"

# Replace the default site with ours
RUN rm -f /etc/nginx/conf.d/default.conf
COPY nginx.conf /etc/nginx/conf.d/taskflow.conf
COPY public/ /usr/share/nginx/html/

# 1) Stamp the build version into the page (shown under "Deployment")
# 2) Fail the image build if the Nginx config has a syntax error
RUN sed -i "s/__FRONTEND_VERSION__/${APP_VERSION}/g" /usr/share/nginx/html/index.html \
 && nginx -t

EXPOSE 80
HEALTHCHECK --interval=10s --timeout=5s --start-period=5s --retries=5 CMD ["wget", "-qO-", "http://127.0.0.1/nginx-health"]