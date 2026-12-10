# The fleet server: a static Go binary in an empty (scratch) image. Build from the repo root:
#   docker build -f services/fleet/Dockerfile .
FROM golang:1.27.4-alpine AS build
WORKDIR /src/services/fleet
COPY services/fleet/go.mod services/fleet/go.sum ./
RUN go mod download
COPY services/fleet/ ./
# Static (no cgo) and stripped, so it runs in scratch with nothing else in the image.
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/fleet ./cmd/fleet

FROM scratch
COPY --from=build /out/fleet /fleet
COPY contracts/site-atx1.json contracts/robot-models.json /contracts/
ENV FLEET_ADDR=0.0.0.0:8090 \
    FLEET_SITE=/contracts/site-atx1.json \
    FLEET_ROBOT_MODELS=/contracts/robot-models.json
USER 65534:65534
EXPOSE 8090
ENTRYPOINT ["/fleet"]
