package ph.coop.cic.web;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.server.ResponseStatusException;

/** Every error leaves the server as {@code {"message": ...}}: refusals as written, unexpected failures in everyday words with a reference to find the cause in the log. */
@RestControllerAdvice
public class ErrorBodies {

    private static final Logger log = LoggerFactory.getLogger(ErrorBodies.class);

    private static ResponseEntity<Map<String, Object>> body(HttpStatus status, String message, String code) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("message", message);
        if (code != null) m.put("code", code);
        return ResponseEntity.status(status).body(m);
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, Object>> refused(ResponseStatusException e) {
        return body(HttpStatus.valueOf(e.getStatusCode().value()), e.getReason() == null ? "Refused." : e.getReason(), null);
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<Map<String, Object>> denied(AccessDeniedException e) {
        return body(HttpStatus.FORBIDDEN, "Your role does not allow this. Nothing was changed. Ask an administrator of the CIC app.", "FORBIDDEN");
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<Map<String, Object>> tooBig(MaxUploadSizeExceededException e) {
        return body(HttpStatus.PAYLOAD_TOO_LARGE, "The file is larger than 60 MB. Nothing was imported. Split it or remove unused columns.", null);
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, Object>> unexpected(Exception e) {
        String ref = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        log.error("Unexpected failure, reference {}", ref, e);
        return body(HttpStatus.INTERNAL_SERVER_ERROR, "Something went wrong on the server and nothing was changed. Try again; if it happens again, give the administrator reference " + ref + " (it is in the server log).", "SERVER_ERROR");
    }
}
