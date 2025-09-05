import * as vscode from "vscode";

type TextSearchResult = {
  uri: vscode.Uri;
  ranges: vscode.Range | vscode.Range[];
  preview?: { text?: string, toString?: () => string };
};

type Hit = {
  uri: vscode.Uri;
  range: vscode.Range;
  preview?: string;
};

export function activate(context: vscode.ExtensionContext) {
  const disposable = vscode.commands.registerCommand(
    "logFinder.findToLogText",
    async () => {
      // 1) 클립보드에서 로그 문구 읽기
      const raw = await vscode.env.clipboard.readText();
      const searchText = (raw ?? "").trim();

      if (!searchText) {
        vscode.window.showWarningMessage("클립보드에 검색할 텍스트가 없습니다.");
        return;
      }

      // 2) 설정값 읽기
      const cfg = vscode.workspace.getConfiguration("logFinder");
      const excludeGlobs = cfg.get<string[]>("excludeGlobs") ?? [];
      const maxResults = cfg.get<number>("maxResults") ?? 50;

      // 3) 워크스페이스 전체에서 문자열 검색
      const results: Hit[] = [];
      const cts = new vscode.CancellationTokenSource();

      // 모든 파일 찾기
      const excludePattern = excludeGlobs.length > 0 ? `{${excludeGlobs.join(',')}}` : undefined;
      const files = await vscode.workspace.findFiles('**/*', excludePattern, maxResults, cts.token);
      
      // 각 파일에서 텍스트 검색
      for (const file of files) {
        try {
          const document = await vscode.workspace.openTextDocument(file);
          const text = document.getText();
          const lines = text.split('\n');
          
          // 각 줄에서 검색어 찾기
          for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
            const line = lines[lineIndex];
            let charIndex = line.indexOf(searchText);
            
            while (charIndex !== -1) {
              const range = new vscode.Range(
                new vscode.Position(lineIndex, charIndex),
                new vscode.Position(lineIndex, charIndex + searchText.length)
              );
              
              // 미리보기 텍스트 생성 (최대 120자)
              const previewStart = Math.max(0, charIndex - 40);
              const previewEnd = Math.min(line.length, charIndex + searchText.length + 40);
              const preview = line.substring(previewStart, previewEnd);
              
              results.push({ uri: file, range, preview });
              
              // 같은 줄에서 다음 검색어 찾기
              charIndex = line.indexOf(searchText, charIndex + 1);
              
              // 최대 결과 수 제한
              if (results.length >= maxResults) {
                break;
              }
            }
            
            if (results.length >= maxResults) {
              break;
            }
          }
          
          if (results.length >= maxResults) {
            break;
          }
        } catch (error) {
          // 파일 읽기 오류 무시
          continue;
        }
      }

      if (results.length === 0) {
        vscode.window.showErrorMessage(`"${searchText}" 을(를) 포함한 코드가 없습니다.`);
        return;
      }

      // 4) 결과가 하나면 즉시 점프, 여러 개면 QuickPick
      let pick: Hit | undefined;

      if (results.length === 1) {
        pick = results[0];
      } else {
        const items = results.map((r, i) => {
          const rel = vscode.workspace.asRelativePath(r.uri);
          const line = r.range.start.line + 1;
          const desc = (r.preview ?? "").trim().slice(0, 120);
          return {
            label: `${rel}:${line}`,
            description: desc,
            idx: i,
          };
        });

        const chosen = await vscode.window.showQuickPick(items, {
          placeHolder: `총 ${results.length}개 결과 ─ 이동할 위치를 선택하세요.`,
          matchOnDescription: true,
        });
        if (!chosen) return;
        pick = results[chosen.idx];
      }

      if (!pick) return;

      // 5) 파일 열고 위치로 이동
      const doc = await vscode.workspace.openTextDocument(pick.uri);
      const editor = await vscode.window.showTextDocument(doc);
      const pos = pick.range.start;

      editor.selection = new vscode.Selection(pos, pos);
      editor.revealRange(pick.range, vscode.TextEditorRevealType.InCenter);
    }
  );

  context.subscriptions.push(disposable);
}

export function deactivate() {}