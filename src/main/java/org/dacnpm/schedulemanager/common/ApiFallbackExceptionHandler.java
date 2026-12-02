package org.dacnpm.schedulemanager.common;

import java.util.*;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.dao.*;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** Handles common failures missed by module-specific advice without leaking database details. */
@RestControllerAdvice
@Order(Ordered.LOWEST_PRECEDENCE)
public class ApiFallbackExceptionHandler {
    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<?> conflict(DataIntegrityViolationException error) {
        return ResponseEntity.status(409).body(Map.of("code","DATA_CONFLICT","error","Dữ liệu trùng, tham chiếu không hợp lệ hoặc đang được sử dụng."));
    }
    @ExceptionHandler(ApiException.class)
    public ResponseEntity<?> business(ApiException error) {
        return ResponseEntity.status(error.getStatus()).body(Map.of("code",error.getCode(),"error",error.getMessage(),"details",error.getDetails()));
    }
    @ExceptionHandler({org.springframework.http.converter.HttpMessageNotReadableException.class,
        org.springframework.web.bind.MissingServletRequestParameterException.class,
        org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class})
    public ResponseEntity<?> invalid(Exception error) {
        return ResponseEntity.badRequest().body(Map.of("code","INVALID_REQUEST","error","JSON hoặc tham số yêu cầu không hợp lệ."));
    }
}
