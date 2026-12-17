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

    @PostMapping("/start")
    QueueService.View start(@Valid @RequestBody QueueService.Create body) {
        return queue.start(website.workspaceOwner(),body);
    }

    @PostMapping("/batches/{id}/next")
    ResponseEntity<QueueService.View> next(@PathVariable UUID id) {
        var task=queue.next(website.workspaceOwner(),id);
        return task==null?ResponseEntity.noContent().build():ResponseEntity.ok(task);
    }

    record Observation(@jakarta.validation.constraints.NotNull
        @jakarta.validation.constraints.Pattern(regexp="查验一致|一致|不一致|查验不一致|发票作废|已作废|查无此票")
        String outcome, @jakarta.validation.constraints.NotBlank String invoiceNumber) {}

    @PostMapping("/tasks/{id}/record")
    QueueService.View record(@PathVariable UUID id,@RequestBody @Valid Observation observation) {
        return queue.observe(website.workspaceOwner(),id,observation.invoiceNumber(),observation.outcome());
    }

    @PostMapping("/tasks/{id}/pause")
    QueueService.View pause(@PathVariable UUID id,@RequestParam(defaultValue="false") boolean limited) {
        UUID owner=website.workspaceOwner();
        if(limited) {
            queue.get(owner,id);
            queue.state(owner,"website");
        }
        return queue.release(owner,id);
    }

    record CaptchaInput(@jakarta.validation.constraints.Size(max=4_000_000) String imageBase64,@jakarta.validation.constraints.Size(max=80) String hint) {}

    @PostMapping("/captcha/ocr")
    Object captcha(@Valid @RequestBody CaptchaInput body) {
        website.workspaceOwner();
        return tasks.captcha(body.imageBase64(),body.hint());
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
