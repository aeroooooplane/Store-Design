# 模型列表缩略图

本轮按实际目录与选择规则审核两套SI的国内外列表：SI1.0每市场29项、SI2.0每市场37项，共55份缩略图来源（含各市场字标）。不改变模型型号、尺寸、排序、选择规则或三维材质。

## 显示与资源

卡片图从56×42增大为72×54 CSS像素。派生图统一216×162像素，裁去多余外部留白后按比例居中，主体完整保留；横向字标和纵向模型不会拉伸或裁头。已有透明通道作为主体依据，不二次扣白；白底图片仅去除与图像外边缘连通的近纯白背景。独立字标按中性灰文字处理白底，包含字母闭合字腔；自定义LOGO保留原有字样显示大小。广告机白框与独立挂件按已审核的原图轮廓保留，灯箱画面内部的白色版面属于内容，保留原状。

55张WebP总计414774字节，随前端打包、按可见区域懒加载及异步解码。工作台无需加载大原图或运行去背景算法；原始图片、GLB与共享资源库均只读。

普通目录图按源图SHA绑定。原图更新后自动回退当前目录图片，避免把旧派生图当成新画面。派生图加载失败时回退原图；两者失败显示占位并保留名称和添加入口。市场字标采用对应市场图片。

## 可复现制作

来源、源图SHA及特殊白色表面保护规则记录于 `tools/library/model-picker-thumbnail-sources.json`。工具核对源图SHA后输出派生文件，SHA不符会停止，要求先重新审图。原图可来自只读资源连接或按清单key保存的缓存目录。

```powershell
node tools/library/build-picker-thumbnails.mjs --source-dir <原图缓存目录> --out apps/web/src/features/workbench/model-thumbnails --audit <工作树外审核JSON> --index apps/web/src/features/workbench/model-thumbnail-data.ts
pnpm exec prettier --write apps/web/src/features/workbench/model-thumbnail-data.ts
node --test tools/library/normalize-picker-thumbnail.test.mjs
```

生成工具不自动改共享源图或资源锁。新增或更新目录图片时需再次审核并生成派生图；运行时先使用新原图作为回退，不静默复用旧图。

## 验证

- 浏览器使用实际107条只读目录快照和生产ModelPicker组件；四种组合共132个展示项全部请求新派生图且全部加载成功，实际72×54像素，错误日志0。
- 核对白色柜体、细桌腿、四凳组合、黑色沙发、赛车及国内外字标，搜索赛车与点击添加正常。组件页未改用户项目数据。
- 31项列表/回退专项通过；7项图像专项验证白色模型表面、独立部件、真实轮廓保护、灯箱白版、尺寸、透明外角及总字节预算。
- 全仓1248项通过（shared 323、web 677、database 7、api 241），静态、类型及前端构建通过；最终主线合流与CI、格式及独立复核随本功能PR记录。
