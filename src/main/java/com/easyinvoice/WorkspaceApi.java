package com.easyinvoice;

import java.util.*;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/workspace")
class WorkspaceApi {
    private final WebsiteIdentity website;
    private final QueueService queue;
    private final TasksApi tasks;

    WorkspaceApi(WebsiteIdentity website, QueueService queue, TasksApi tasks) {
        this.website=website;
        this.queue=queue;
        this.tasks=tasks;
    }

    @GetMapping("/batches")
    List<QueueService.Summary> list() { return queue.list(website.workspaceOwner()); }

    @PostMapping("/batches")
    Map<String,UUID> create(@Valid @RequestBody QueueService.Create body) {
        return Map.of("batchId",queue.create(website.workspaceOwner(),body));
    }

    @GetMapping("/batches/{id}")
    List<QueueService.View> detail(@PathVariable UUID id) {
        return queue.bundle(website.workspaceOwner(),id,false).tasks();
    }

    @GetMapping("/{type:excel|package}/{id}")
    ResponseEntity<byte[]> download(@PathVariable String type,@PathVariable UUID id) {
        return tasks.export(website.workspaceOwner(),id,type.equals("excel"));
    }
}
