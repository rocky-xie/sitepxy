# Vercel Website Proxy

声明：此项目仅供技术学习，不进行任何获利

## Quick start

Chinese Notice: 如果无法查看此文档中的图片,请下载次项目后在自己电脑查看此 README.md

1、Fork this repository

2、使用 Node.js 22 或 24。执行 `npm ci`、`npm test` 和 `npm run build`，然后用 `npm start` 启动。Vercel 项目选择 Next.js，使用默认构建和输出设置，删除控制台中旧的 /api/proxy 重写规则（如有）。

`app/[[...path]]/route.js` 接收首页和子路径，`lib/proxy.mjs` 固定转发到 https://www.google.com，另以 `/_google-consent/` 处理 consent.google.com 的同意页。请使用独立域名，仅用于匿名搜索。代理可以读取查询和 Cookie，请勿用于登录、支付或与其他应用共用 Cookie。外部搜索结果、其他 Google 子域、脚本动态生成的绝对地址仍可能直接访问原站。

部署后在浏览器网络面板检查首页提交、`/search?q=中文%2Btest`、第二页及图片请求。确认地址、查询参数和跳转目标。Google 可能向数据中心 IP 返回 429、/sorry/ 或包含 /httpservice/retry/enablejs 的验证页（也可能是 200）。代理保留上游验证，不保证 Google 接受请求。502/504 请检查 Vercel 函数日志及出站连接。

3、Registering your vercel account [vercel](https://vercel.com/)  
4、To bind your GitHub account in Vercel's settings, please follow the steps below.

![bind github account](./asset/224318.jpg)

5、To configure your Vercel repository, please follow the instructions below.

To import a Git repository, follow these steps: Overview => Add New... => Project.

![import git repository](./asset/224748.jpg)

Click the "Continue with GitHub" button.

![looking your own rep](./asset/225212.jpg)

To import your forked repository, such as Google, please follow the steps below.

![Click Deploy](./asset/225542.jpg)

The deploy process is currently underway. Please wait for it to complete.

![Deploy success](./asset/225816.jpg)

The domain vercel for you.

In 2022, the Vercel domain name in mainland China may experience DNS pollution, so it is advisable to register a domain name within mainland China. Typically, beginners on major domain name platforms can obtain a domain name with one-year usage rights for 1 RMB.

![Vercel Domain](./asset/230030.jpg)

6、Register your own domain name and complete the real-name registration process in accordance with the real-name registration rules of the domain name registrar.

No more elaboration, if you encounter problems, you can submit an issue, and some netizens will answer your questions with each other.

7、To configure your own domain and cname.

![](./asset/230712.jpg)
![](./asset/231001.jpg)

Manage your domain name.

![](./asset/231513.jpg)

The TXT record needs to fill in the content provided by vercel above, and the cname is the same.

![](./asset/231835.jpg)

8、Enjoy it.

`https://google.{{mydomain}}.com`

![](./asset/232007.jpg)

![](./asset/232111.jpg)

9、Modify the default browser engine for your own service.

![](./asset/232617.jpg)

![](./asset/232857.jpg)

Setting the default item.

![](./asset/232826.jpg)

## Change which data center your service is in.

This affects your ip address when you use google search.

![](./asset/233500.jpg)

## 搜索结果跳转测试

执行 `npm run test:navigation`，使用 Chromium 点击模拟结果，逐跳检查导航域名及点击跟踪请求。默认使用 /usr/bin/chromium，可通过 CHROMIUM 指定浏览器路径。fixture.vercel.app 仅是测试用的模拟域名。

部署后可执行 `PROXY_ORIGIN=https://你的部署域名 npm run test:navigation`。脚本搜索 vercel，逐个点击首个结果页中包含 h3 的链接，记录跳转域名。测试将新标签链接改为在当前页打开，拦截外部页面导航。遇到验证页、缺少结果、直连 Google 导航或 ping 时测试失败。第三方结果可直接打开，测试不检查所有静态资源，也不保证覆盖脚本创建的新窗口。
