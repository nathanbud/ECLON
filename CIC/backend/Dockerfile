# Builds and runs the CIC server. Used by docker compose --profile app.
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml .
RUN mvn -q -B dependency:go-offline
COPY src ./src
RUN mvn -q -B -DskipTests package

FROM eclipse-temurin:21-jre
WORKDIR /app
RUN useradd --system --home /app cic && mkdir -p /app/logs && chown cic /app/logs
COPY --from=build /src/target/cic-server.jar /app/cic-server.jar
USER cic
EXPOSE 8095
ENTRYPOINT ["java", "-jar", "/app/cic-server.jar"]
