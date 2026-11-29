package org.dacnpm.schedulemanager.common;

import java.util.*;
import org.springframework.core.MethodParameter;
import org.springframework.http.*;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.server.*;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyAdvice;

/** One public error envelope; attendance JDBC column names are not exposed as API field names. */
@RestControllerAdvice
public class ApiContractAdvice implements ResponseBodyAdvice<Object> {
    @Override public boolean supports(MethodParameter method, Class<? extends HttpMessageConverter<?>> converter) {
        return org.springframework.http.converter.json.MappingJackson2HttpMessageConverter.class.isAssignableFrom(converter);
    }
    @Override public Object beforeBodyWrite(Object body, MethodParameter method, MediaType media,
            Class<? extends HttpMessageConverter<?>> converter, ServerHttpRequest request, ServerHttpResponse response) {
        if (!request.getURI().getPath().startsWith("/api/")) return body;
        int status = response instanceof ServletServerHttpResponse servlet ? servlet.getServletResponse().getStatus() : 200;
        if (status >= 400) {
            Map<String,Object> out = new LinkedHashMap<>();
            if (body instanceof Map<?,?> map) map.forEach((key,value)->out.put(String.valueOf(key),value));
            out.putIfAbsent("code", code(status));
            out.putIfAbsent("error", out.getOrDefault("message", "Yêu cầu không hợp lệ."));
            out.putIfAbsent("details", List.of());
            out.remove("message"); out.remove("timestamp"); out.remove("path");
            if(out.get("status") instanceof Number)out.remove("status");
            return out;
        }
        return request.getURI().getPath().startsWith("/api/attendance/") ? camelCase(body) : body;
    }
    public static String code(int status) {
        return switch(status) {
            case 400 -> "VALIDATION_FAILED"; case 401 -> "UNAUTHORIZED"; case 403 -> "FORBIDDEN";
            case 404 -> "NOT_FOUND"; case 405 -> "METHOD_NOT_ALLOWED"; case 409 -> "DATA_CONFLICT";
            case 415 -> "UNSUPPORTED_MEDIA_TYPE"; case 422 -> "VALIDATION_FAILED"; default -> "REQUEST_FAILED";
        };
    }
    private Object camelCase(Object body) {
        if(body instanceof List<?> list) return list.stream().map(this::camelCase).toList();
        if(body instanceof Map<?,?> map) {
            Map<String,Object> out=new LinkedHashMap<>();
            map.forEach((key,value)->{
                String name=String.valueOf(key);
                var matcher=java.util.regex.Pattern.compile("_([a-z])").matcher(name);
                out.put(matcher.replaceAll(m->m.group(1).toUpperCase(Locale.ROOT)),camelCase(value));
            });
            return out;
        }
        return body;
    }
}
