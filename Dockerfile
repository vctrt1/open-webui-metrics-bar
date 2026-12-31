ARG BASE_IMAGE
FROM ${BASE_IMAGE}
COPY server/inject.py metrics-bar.js model-context.json /opt/metrics-build/
RUN python /opt/metrics-build/inject.py /app/build /opt/metrics-build/metrics-bar.js
