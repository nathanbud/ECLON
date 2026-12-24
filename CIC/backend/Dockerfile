# Builds and runs the CIC server. Used by docker compose.
FROM maven:3.9-eclipse-temurin-25 AS build
WORKDIR /src
COPY pom.xml .
COPY src ./src
# the cache keeps the downloaded libraries between builds
RUN --mount=type=cache,target=/root/.m2 mvn -q -B -Dmaven.test.skip=true package

FROM eclipse-temurin:25-jre
WORKDIR /app
# 999: the backup container gives its files to this number, so the server can read them
RUN useradd --system --uid 999 --home /app cic && mkdir -p /app/logs && chown cic /app/logs
COPY --from=build /src/target/cic-server.jar /app/cic-server.jar
USER cic
EXPOSE 8095
# out of memory: stop, so Docker starts it again
ENTRYPOINT ["java", "-XX:+ExitOnOutOfMemoryError", "-jar", "/app/cic-server.jar"]
