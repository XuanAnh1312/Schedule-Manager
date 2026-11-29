package org.dacnpm.schedulemanager.common;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.http.server.ServletServerHttpResponse;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;

class ApiContractAdviceTest {
    final ApiContractAdvice advice=new ApiContractAdvice();
    Object apply(String path,int status,Object body) {
        var response=new MockHttpServletResponse();response.setStatus(status);
        return advice.beforeBodyWrite(body,null,MediaType.APPLICATION_JSON,MappingJackson2HttpMessageConverter.class,
            new org.springframework.http.server.ServletServerHttpRequest(new MockHttpServletRequest("GET",path)),new ServletServerHttpResponse(response));
    }
    @Test void legacyErrorsHaveTheSameEnvelopeAndRetainDomainCodes() {
        assertEquals(Map.of("code","FORBIDDEN","error","Không có quyền","details",List.of()),
            apply("/api/attendance/audit",403,Map.of("error","Không có quyền")));
        var normalized=(Map<?,?>)apply("/api/periods",409,Map.of("code","STALE_VERSION","error","Reload","details",List.of("version")));
        assertEquals("STALE_VERSION",normalized.get("code"));
        assertEquals(List.of("version"),normalized.get("details"));
    }
    @Test void attendanceUsesCamelCaseWithoutRenamingRuleParameterKeys() {
        var body=List.of(Map.of("clock_in_at","now","user_id","alice"));
        assertEquals(List.of(Map.of("clockInAt","now","userId","alice")),apply("/api/attendance/records",200,body));
        var rules=Map.of("target_hours","40");
        assertEquals(rules,apply("/api/rules/effective",200,rules));
    }
    @Test void integrityViolationsReturnConflictWithoutSqlDetails() {
        var response=new ApiFallbackExceptionHandler().conflict(new org.springframework.dao.DataIntegrityViolationException("secret SQL"));
        assertEquals(409,response.getStatusCode().value());
        assertFalse(response.getBody().toString().contains("secret SQL"));
    }
    @Test void databaseHealthKeepsItsOperationalStatusOnFailure() {
        var body=(Map<?,?>)apply("/api/health/database",503,Map.of("status","DOWN","database","unavailable"));
        assertEquals("DOWN",body.get("status"));
        assertEquals(List.of(),body.get("details"));
    }
}
