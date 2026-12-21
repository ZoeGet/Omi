# 公开文件检查

这里的脚本在本机检查准备提交的路径及内容，不会上传文件。需要 Git 和 Python 3.10 或更高版本。以下命令均在仓库根目录运行。

| 时机 | 命令 | 检查范围 |
| --- | --- | --- |
| 整理改动时 | `python Tools/Repository/check_publish.py --worktree` | 相对 HEAD 有变化的工作树文件，以及未被忽略的新文件 |
| 选定文件并暂存后 | `python Tools/Repository/check_publish.py` | 暂存区中实际准备提交的文件内容 |
| 修改检查器后 | `python -m unittest discover -s Tools/Repository -v` | 使用合成样本检查过滤规则 |

检查器会标记常见的本地目录、安装包、设备镜像、密钥、凭据和设备序列号。命中时会列出路径或行号并返回非零退出码。请检查原文件，移除敏感内容或将本地文件留在提交之外，然后重新运行检查。

## 提交前仍需人工核对

- 用 `git status --short --untracked-files=all` 核对新增、删除和未跟踪文件。检查器跳过删除项。
- 用 `git diff --cached --check` 和 `git diff --cached` 检查暂存差异。部分暂存时，工作树与暂存区的内容可能不同。
- 逐张查看图片，核对文档中的示例、个人路径、聊天标题、配对码和设备地址。自动检查不识别截图中的文字，也不覆盖全部历史提交。
- 按[贡献指南](../../CONTRIBUTING.md)完成相关构建和测试。通过文件检查仅说明未命中现有规则。

[返回工具目录](../README.md)
